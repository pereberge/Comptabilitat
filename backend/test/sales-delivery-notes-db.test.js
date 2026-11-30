import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {createAccountingService} from '../src/services/accounting.js';
import {createSalesDeliveryNoteService} from '../src/services/sales-delivery-notes.js';
import {createDataBackupService} from '../src/services/data-backup.js';
import {readBackup} from '../src/services/backup-format.js';
import {createContextService} from '../src/services/context.js';
import {createApp} from '../src/app.js';
import {companyScope} from '../src/middleware/company-scope.js';
import {accessControl} from '../src/middleware/access.js';

const error=code=>cause=>cause.code===code;
test('MySQL sales delivery notes: lifecycle, isolation, permissions, atomicity and backups',{skip:process.env.TEST_MYSQL!=='1'},async t=>{
 const pool=mysql.createPool(config.database),ids=[];let server;
 const count=async(table,companyId)=>(await pool.execute('SELECT COUNT(*) AS total FROM '+table+' WHERE company_id=?',[companyId]))[0][0].total;
 const companyName='Synthetic sales '+randomUUID();
 try{
  for(const name of [companyName,'Foreign '+companyName,companyName]){
   const [company]=await pool.execute('INSERT INTO companies(name,delivery_notes_enabled,sales_tickets_enabled) VALUES (?,1,1)',[name]);ids.push(company.insertId);
   await pool.execute("INSERT INTO accounting_exercises(company_id,name,start_date,end_date,is_default) VALUES (?,'2026','2026-01-01','2026-12-31',1)",[company.insertId]);
  }
  const [companyId,foreignId,targetId]=ids,accounting=createAccountingService(pool,companyId),foreignAccounting=createAccountingService(pool,foreignId);
  const customer=await accounting.createAccount({code:'4300.0001',description:'Synthetic customer'}),supplier=await accounting.createAccount({code:'4000.0001',description:'Synthetic supplier'});
  const foreignCustomer=await foreignAccounting.createAccount({code:'4300.0001',description:'Foreign customer'});
  const items=[];
  for(const owner of [companyId,foreignId]){
   const [unit]=await pool.execute("INSERT INTO purchase_units(company_id,code,name) VALUES (?,'u','Synthetic unit')",[owner]);
   const [item]=await pool.execute("INSERT INTO purchase_items(company_id,code,description,unit_id) VALUES (?,'TEST','Synthetic item',?)",[owner,unit.insertId]);items.push(item.insertId);
  }
  const service=createSalesDeliveryNoteService(pool,companyId,'synthetic-sales'),foreign=createSalesDeliveryNoteService(pool,foreignId);
  const body=(reference='AV-'+randomUUID())=>({customer_account_id:customer.id,reference,document_date:'2026-11-28',notes:'Synthetic only',request_id:randomUUID(),lines:[{item_id:items[0],description:'Synthetic service',quantity:'2.5',unit_price:'3.1',discount_rate:'10',tax_rate:'21'}]});
  let note;
  await t.test('concurrent creation retries create one note with exact totals and no accounting entries',async()=>{
   const request=body(),results=await Promise.all([service.save(null,request),service.save(null,request)]);note=results[0];
   assert.equal(results[0].id,results[1].id);assert.equal(results.filter(row=>row.replayed).length,1);assert.equal(await count('sales_delivery_notes',companyId),1);
   assert.equal(note.totals.base,'6.98');assert.equal(note.totals.tax_amount,'1.47');assert.equal(note.totals.total,'8.45');assert.equal(note.status,'draft');
   await assert.rejects(service.save(null,{...request,notes:'Different'}),error('REQUEST_CONFLICT'));
   assert.equal(await count('journal_entries',companyId),0);assert.equal(await count('trade_invoices',companyId),0);assert.equal(await count('portfolio_receipts',companyId),0);
  });
  await t.test('draft changes require the current version and retain an audit trail',async()=>{
   const update={...body(note.reference),version:note.version};update.lines[0].quantity='1.5';update.lines[0].unit_price='9.99';update.lines[0].discount_rate='0';
   await assert.rejects(service.save(note.id,{...update,version:0}),error('SALES_DELIVERY_NOTE_CHANGED'));
   note=await service.save(note.id,update);assert.equal(note.version,2);assert.equal(note.lines[0].quantity,'1.500000');assert.equal(note.totals.total,'18.14');
   assert.equal(await count('management_audit_events',companyId),2);
  });
  await t.test('confirmation requires review, is idempotent and prevents editing confirmed notes',async()=>{
   const request={version:note.version,reviewed:true,request_id:randomUUID()};
   await assert.rejects(service.confirm(note.id,{...request,reviewed:false}),error('SALES_DELIVERY_NOTE_REVIEW_REQUIRED'));
   await assert.rejects(service.confirm(note.id,{...request,version:1}),error('SALES_DELIVERY_NOTE_CHANGED'));
   const results=await Promise.all([service.confirm(note.id,request),service.confirm(note.id,request)]);note=results[0];
   assert.equal(note.status,'confirmed');assert.equal(note.confirmed_by,'synthetic-sales');assert.equal(results.filter(row=>row.replayed).length,1);
   await assert.rejects(service.save(note.id,{...body(note.reference),version:note.version}),error('SALES_DELIVERY_NOTE_NOT_DRAFT'));
   assert.equal(await count('journal_entries',companyId),0);assert.equal(await count('management_audit_events',companyId),3);
  });
  await t.test('cancellation keeps the original lines and records a reason instead of deleting the note',async()=>{
   const lines=note.lines;note=await service.cancel(note.id,{version:note.version,reason:'Synthetic cancellation',request_id:randomUUID()});
   assert.equal(note.status,'cancelled');assert.equal(note.cancel_reason,'Synthetic cancellation');assert.deepEqual(note.lines,lines);
   await assert.rejects(service.cancel(note.id,{version:note.version,reason:'Again',request_id:randomUUID()}),error('SALES_DELIVERY_NOTE_CANCELLED'));
  });
  await t.test('company scope, customer prefixes, item ownership and duplicate references are enforced',async()=>{
   await assert.rejects(foreign.get(note.id),error('SALES_DELIVERY_NOTE_NOT_FOUND'));
   await assert.rejects(service.save(null,{...body(),customer_account_id:foreignCustomer.id}),error('SALES_DELIVERY_NOTE_CUSTOMER'));
   await assert.rejects(service.save(null,{...body(),customer_account_id:supplier.id}),error('SALES_DELIVERY_NOTE_CUSTOMER'));
   const wrongItem=body();wrongItem.lines[0].item_id=items[1];await assert.rejects(service.save(null,wrongItem),error('SALES_DELIVERY_NOTE_ITEM'));
   await assert.rejects(service.save(null,body(note.reference)),error('SALES_DELIVERY_NOTE_DUPLICATE'));
   await foreign.save(null,{...body(note.reference),customer_account_id:foreignCustomer.id,lines:[{description:'Foreign service',quantity:'1',unit_price:'1',tax_rate:'0'}]});
   assert.equal((await service.list()).length,1);assert.equal((await foreign.list()).length,1);
   const unpriced=body();unpriced.lines[0].unit_price=null;const draft=await service.save(null,unpriced);
   const confirmed=await service.confirm(draft.id,{version:draft.version,reviewed:true,request_id:randomUUID()});assert.equal(confirmed.totals.unpriced,true);assert.equal(confirmed.lines[0].unit_price,null);
  });
  function wrappedPool(inject){return {async getConnection(){const db=await pool.getConnection();return {execute(sql,args){inject(sql);return db.execute(sql,args);},beginTransaction:()=>db.beginTransaction(),commit:()=>db.commit(),rollback:()=>db.rollback(),release:()=>db.release()};}};}
  await t.test('a late failure rolls back header, lines, request and audit together',async()=>{
   const before=await Promise.all(['sales_delivery_notes','sales_delivery_note_lines','management_requests','management_audit_events'].map(table=>count(table,companyId)));
   const failing=createSalesDeliveryNoteService(wrappedPool(sql=>{if(sql.startsWith('INSERT INTO management_audit_events'))throw new Error('Injected sales failure');}),companyId);
   await assert.rejects(failing.save(null,body()),/Injected sales failure/);
   const after=await Promise.all(['sales_delivery_notes','sales_delivery_note_lines','management_requests','management_audit_events'].map(table=>count(table,companyId)));assert.deepEqual(after,before);
  });
  await t.test('a deadlock retry does not retain the rolled-back generated ID',async()=>{
   let first=true;const retrying=createSalesDeliveryNoteService(wrappedPool(sql=>{if(first&&sql.startsWith('INSERT INTO sales_delivery_note_lines')){first=false;throw Object.assign(new Error('Synthetic deadlock'),{code:'ER_LOCK_DEADLOCK'});}}),companyId);
   const before=await count('sales_delivery_notes',companyId),saved=await retrying.save(null,body());assert.equal((await service.get(saved.id)).lines.length,1);assert.equal(await count('sales_delivery_notes',companyId),before+1);
  });
  await t.test('HTTP endpoints require accounting write permission and enforce assigned companies',async()=>{
   let allowed=false;const access=accessControl({current:async()=>({key:'synthetic-sales',role:'user',company_ids:[companyId],permissions:{accounting_write:allowed}})});
   server=createApp(createContextService(pool,companyId),accounting,companyScope(pool,companyId),access).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
   const url='http://127.0.0.1:'+server.address().port+'/api/sales-delivery-notes',request=body();
   const options={method:'POST',headers:{'Content-Type':'application/json','X-Company-Id':String(companyId)},body:JSON.stringify(request)};
   assert.equal((await fetch(url,options)).status,403);allowed=true;assert.equal((await fetch(url,options)).status,201);
   assert.equal((await fetch(url,{headers:{'X-Company-Id':String(foreignId)}})).status,403);
   const response=await fetch(url+'?status=confirmed',{headers:{'X-Company-Id':String(companyId)}});assert.equal(response.status,200);assert.ok((await response.json()).every(row=>row.company_id===companyId&&row.status==='confirmed'));
  });
  await t.test('company backup and restore retain notes, prices, customer and item links, and audit identity',async()=>{
   const backup=await createDataBackupService(pool,companyId).export(),archive=readBackup(backup.file);
   assert.equal(archive.tables.sales_delivery_notes.length,await count('sales_delivery_notes',companyId));assert.ok(archive.tables.sales_delivery_note_lines.some(row=>row.unit_price===null));
   const restore=createDataBackupService(pool,targetId),preview=await restore.preview(backup.file);assert.equal(preview.ready,true,JSON.stringify(preview.blockers));
   try{await restore.restore({token:preview.token,request_id:randomUUID(),confirm:true});}finally{await restore.discard(preview.token);}
   const target=createSalesDeliveryNoteService(pool,targetId),restored=(await target.list()).find(row=>row.reference===note.reference);assert.ok(restored);assert.notEqual(restored.id,note.id);
   const detail=await target.get(restored.id);assert.equal(detail.status,'cancelled');assert.equal(detail.cancel_reason,note.cancel_reason);assert.notEqual(detail.customer_account_id,customer.id);assert.notEqual(detail.lines[0].item_id,items[0]);assert.equal(detail.totals.total,note.totals.total);
   const [audit]=await pool.execute("SELECT entity_id,after_data FROM management_audit_events WHERE company_id=? AND entity_type='sales_delivery_note' AND action='cancel'",[targetId]);
   assert.equal(audit[0].entity_id,restored.id);const snapshot=typeof audit[0].after_data==='string'?JSON.parse(audit[0].after_data):audit[0].after_data;
   assert.equal(snapshot.id,restored.id);assert.equal(snapshot.customer_account_id,detail.customer_account_id);assert.equal(snapshot.lines[0].item_id,detail.lines[0].item_id);
   assert.equal(await count('journal_entries',companyId),0);assert.equal(await count('trade_invoices',companyId),0);assert.equal(await count('journal_entries',targetId),0);
  });
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  for(const companyId of ids){
   for(const table of ['data_restores','management_requests','management_audit_events','sales_delivery_note_lines','sales_delivery_notes','purchase_items','purchase_units','company_logos','company_details','accounting_exercises'])await pool.execute('DELETE FROM '+table+' WHERE company_id=?',[companyId]);
   const [accounts]=await pool.execute('SELECT id FROM accounts WHERE company_id=? ORDER BY LENGTH(code) DESC',[companyId]);for(const account of accounts)await pool.execute('DELETE FROM accounts WHERE company_id=? AND id=?',[companyId,account.id]);
   await pool.execute('DELETE FROM companies WHERE id=?',[companyId]);
  }
  await pool.end();
 }
});
