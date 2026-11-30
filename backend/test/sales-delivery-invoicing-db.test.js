import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {createAccountingService} from '../src/services/accounting.js';
import {createSalesDeliveryNoteService} from '../src/services/sales-delivery-notes.js';
import {createSalesDeliveryInvoicingService} from '../src/services/sales-delivery-invoicing.js';
import {createInvoiceService} from '../src/services/invoices.js';
import {createInvoiceDeletionService} from '../src/services/invoice-deletion.js';
import {createExerciseClearService} from '../src/services/exercise-clear.js';
import {createDataBackupService} from '../src/services/data-backup.js';
import {readBackup,packBackup,sealBackup} from '../src/services/backup-format.js';
import {requiredPermission} from '../src/middleware/access.js';

const error=code=>cause=>cause.code===code;
test('MySQL sales delivery invoicing: review, atomic posting, provenance, cancellations and backups',{skip:process.env.TEST_MYSQL!=='1'},async t=>{
 const pool=mysql.createPool(config.database),ids=[],years=[];
 const count=async(table,companyId)=>(await pool.execute('SELECT COUNT(*) AS total FROM '+table+' WHERE company_id=?',[companyId]))[0][0].total;
 const name='Synthetic delivery invoices '+randomUUID();
 try{
  for(const companyName of [name,'Foreign '+name,name]){
   const [company]=await pool.execute('INSERT INTO companies(name) VALUES (?)',[companyName]);ids.push(company.insertId);
   const [year]=await pool.execute("INSERT INTO accounting_exercises(company_id,name,start_date,end_date,is_default) VALUES (?,'2026','2026-01-01','2026-12-31',1)",[company.insertId]);years.push(year.insertId);
  }
  const [companyId,foreignId,targetId]=ids,[year]=years,accounting=createAccountingService(pool,companyId);
  const customer=await accounting.createAccount({code:'4300.0001',description:'Synthetic customer'}),other=await accounting.createAccount({code:'4300.0002',description:'Other customer'});
  const income=await accounting.createAccount({code:'7000.0001',description:'Sales'}),vat=await accounting.createAccount({code:'4770.0001',description:'VAT'});
  const foreignCustomer=await createAccountingService(pool,foreignId).createAccount({code:'4300.0001',description:'Foreign customer'});
  const notes=createSalesDeliveryNoteService(pool,companyId),service=createSalesDeliveryInvoicingService(pool,companyId),invoices=createInvoiceService(pool,companyId);
  async function make(reference,price='10',owner=customer.id,confirm=true){const note=await notes.save(null,{customer_account_id:owner,reference,document_date:'2026-11-01',request_id:randomUUID(),lines:[{description:'Synthetic service',quantity:'2',unit_price:price,tax_rate:'21'}]});return confirm?notes.confirm(note.id,{version:note.version,reviewed:true,request_id:randomUUID()}):note;}
  const first=await make('ALB-1'),second=await make('ALB-2','5'),unpriced=await make('ALB-3',null),different=await make('ALB-OTHER','10',other.id),draft=await make('ALB-DRAFT','10',customer.id,false);
  const selection=(...rows)=>({exercise_id:year,invoice_date:'2026-11-28',notes:rows.map(row=>({id:row.id,version:row.version}))});
  const request=(preview,reference)=>({...preview.selection,proposal_hash:preview.proposal_hash,reviewed:true,request_id:randomUUID(),form:{...preview.form,reference,offset_account_id:income.id,vat_account_id:vat.id}});
  let preview,postRequest,posted;
  await t.test('preview groups confirmed notes without creating accounting records',async()=>{
   preview=await service.preview(selection(first,second));assert.equal(preview.form.direction,'issued');assert.equal(preview.form.party_account_id,customer.id);assert.equal(preview.form.lines.length,2);
   assert.equal(preview.totals.base_total,'30.00');assert.equal(preview.totals.tax_total,'6.30');assert.equal(preview.totals.total_amount,'36.30');
   assert.equal(await count('journal_entries',companyId),0);assert.equal(await count('trade_invoices',companyId),0);assert.equal(await count('sales_delivery_note_invoices',companyId),0);
   postRequest=request(preview,'FV-ALB-1');
   for(const path of ['/sales-delivery-notes/invoice-preview','/sales-delivery-notes/invoice-post'])assert.equal(requiredPermission('POST',path),'accounting_write');
  });
  await t.test('draft, foreign, mixed-customer and premature invoice selections are rejected',async()=>{
   await assert.rejects(service.preview(selection(first,different)),error('SALES_INVOICE_CUSTOMER'));
   await assert.rejects(service.preview(selection(draft)),error('SALES_INVOICE_NOT_CONFIRMED'));
   await assert.rejects(createSalesDeliveryInvoicingService(pool,foreignId).preview({...selection(first),exercise_id:years[1]}),error('SALES_DELIVERY_NOTE_NOT_FOUND'));
   await assert.rejects(service.preview({...selection(first),exercise_id:years[1]}),error('EXERCISE_NOT_FOUND'));
   await assert.rejects(service.preview({...selection(first),invoice_date:'2026-10-31'}),error('SALES_INVOICE_DATE'));
   const original=first.lines[0];await assert.rejects(service.preview({...selection(first),prices:[{line_id:original.id,unit_price:'2'}]}),error('SALES_INVOICE_PRICES'));
   assert.ok(foreignCustomer.id);
  });
  await t.test('unpriced source lines require explicit prices in the reviewed proposal',async()=>{
   await assert.rejects(service.preview(selection(unpriced)),error('SALES_INVOICE_UNPRICED'));
   const resolved=await service.preview({...selection(unpriced),prices:[{line_id:unpriced.lines[0].id,unit_price:'2.50'}]});
   assert.equal(resolved.totals.total_amount,'6.05');assert.equal((await notes.get(unpriced.id)).lines[0].unit_price,null);
   await assert.rejects(service.preview({...selection(first),prices:[{line_id:999999,unit_price:'1'}]}),error('SALES_INVOICE_PRICES'));
  });
  await t.test('review is mandatory and altered amounts, context or source hashes cannot be posted',async()=>{
   await assert.rejects(service.post({...postRequest,reviewed:false}),error('SALES_INVOICE_REVIEW_REQUIRED'));
   const changed=structuredClone(postRequest);changed.form.lines[0].base='21.00';changed.form.receipts=[];await assert.rejects(service.post(changed),error('SALES_INVOICE_AMOUNTS_CHANGED'));
   await assert.rejects(service.post({...postRequest,form:{...postRequest.form,party_account_id:other.id}}),error('SALES_INVOICE_CONTEXT'));
   await assert.rejects(service.post({...postRequest,proposal_hash:'0'.repeat(64)}),error('SALES_INVOICE_CHANGED'));
   assert.equal(await count('trade_invoices',companyId),0);
  });
  await t.test('a changed customer profile or cancelled source invalidates a preview',async()=>{
   await pool.execute("UPDATE accounts SET description='Changed customer' WHERE company_id=? AND id=?",[companyId,customer.id]);
   try{await assert.rejects(service.post(postRequest),error('SALES_INVOICE_CHANGED'));}finally{await pool.execute("UPDATE accounts SET description='Synthetic customer' WHERE company_id=? AND id=?",[companyId,customer.id]);}
   const source=await make('ALB-STALE'),stale=await service.preview(selection(source));await notes.cancel(source.id,{version:source.version,reason:'Synthetic cancellation',request_id:randomUUID()});
   await assert.rejects(service.post(request(stale,'FV-STALE')),error('SALES_DELIVERY_NOTE_CHANGED'));
  });
  await t.test('failure on the second link rolls back invoice, journals, receipts and the first source update',async()=>{
   const tables=['trade_invoices','journal_entries','journal_lines','portfolio_receipts','sales_delivery_note_invoices','management_audit_events','management_requests'];
   const before=await Promise.all(tables.map(table=>count(table,companyId)));let links=0;
   const failing={async getConnection(){const db=await pool.getConnection();return {execute(sql,args){if(sql.startsWith('INSERT INTO sales_delivery_note_invoices')&&++links===2)throw new Error('Injected sales linking failure');return db.execute(sql,args);},beginTransaction:()=>db.beginTransaction(),commit:()=>db.commit(),rollback:()=>db.rollback(),release:()=>db.release()};}};
   await assert.rejects(createSalesDeliveryInvoicingService(failing,companyId).post(postRequest),/Injected sales linking failure/);
   assert.deepEqual(await Promise.all(tables.map(table=>count(table,companyId))),before);assert.equal((await notes.get(first.id)).version,first.version);assert.equal((await notes.get(second.id)).version,second.version);
  });
  await t.test('concurrent retries post one balanced invoice and preserve every source link',async()=>{
   const results=await Promise.all([service.post(postRequest),service.post(postRequest)]);posted=results[0];assert.equal(results[0].invoice_id,results[1].invoice_id);assert.equal(results.filter(row=>row.replayed).length,1);
   assert.equal(await count('trade_invoices',companyId),1);assert.equal(await count('journal_entries',companyId),1);assert.equal(await count('portfolio_receipts',companyId),1);assert.equal(await count('sales_delivery_note_invoices',companyId),2);
   const invoice=await invoices.get(posted.invoice_id);assert.equal(invoice.direction,'issued');assert.equal(invoice.total_amount,'36.30');assert.equal(invoice.receipts[0].remaining_amount,'36.30');assert.deepEqual(invoice.sales_delivery_notes.map(row=>row.note_id),[first.id,second.id]);
   const [[totals]]=await pool.execute('SELECT SUM(debit) AS debit,SUM(credit) AS credit FROM journal_lines WHERE company_id=? AND entry_id=?',[companyId,posted.entry_id]);assert.equal(totals.debit,totals.credit);assert.equal(totals.debit,'36.30');
   await assert.rejects(service.post({...postRequest,form:{...postRequest.form,notes:'Changed request'}}),error('REQUEST_CONFLICT'));
  });
  await t.test('active invoices prevent duplicate billing, source cancellation and destructive deletion',async()=>{
   const current=await notes.get(first.id);assert.equal(current.version,first.version+1);assert.equal(current.invoices[0].invoice_id,posted.invoice_id);
   await assert.rejects(service.preview(selection(current)),error('SALES_INVOICE_ALREADY_LINKED'));
   await assert.rejects(notes.cancel(current.id,{version:current.version,reason:'Not allowed',request_id:randomUUID()}),error('SALES_INVOICE_ALREADY_LINKED'));
   assert.equal((await notes.list()).find(row=>row.id===first.id).active_invoice_id,posted.invoice_id);
   const deletion=await createInvoiceDeletionService(pool,companyId).preview(posted.invoice_id);assert.equal(deletion.ready,false);assert.ok(deletion.blockers.some(row=>row.code==='sales_delivery_note'));
   const clearing=await createExerciseClearService(pool,companyId).preview(year);assert.ok(clearing.blockers.some(row=>row.code==='sales_delivery_note'));
   const db=await pool.getConnection();try{await db.beginTransaction();const replacement=await createExerciseClearService(pool,companyId).replacementPreview(db,[year]);assert.ok(replacement.blockers.some(row=>row.code==='sales_delivery_note'));}finally{await db.rollback();db.release();}
  });
  await t.test('voiding preserves provenance and permits a new reviewed invoice without duplicating active links',async()=>{
   await invoices.void(posted.invoice_id,{exercise_id:year,date:'2026-11-28',reason:'Synthetic correction',request_id:randomUUID()});
   const current=await notes.get(first.id);assert.equal(current.invoices[0].status,'void');
   const next=await service.preview(selection(current)),replacement=await service.post(request(next,'FV-ALB-2'));
   const history=(await notes.get(first.id)).invoices;assert.equal(history.length,2);assert.equal(history.filter(row=>row.status!=='void').length,1);assert.equal(history.find(row=>row.status!=='void').invoice_id,replacement.invoice_id);
   const otherNote=await notes.get(second.id);await notes.cancel(second.id,{version:otherNote.version,reason:'Cancel after invoice void',request_id:randomUUID()});
  });
  await t.test('resolved missing prices are retained in invoice provenance while the original note is preserved',async()=>{
   const priced=await service.preview({...selection(unpriced),prices:[{line_id:unpriced.lines[0].id,unit_price:'2.50'}]});const result=await service.post(request(priced,'FV-ALB-3'));
   assert.equal((await invoices.get(result.invoice_id)).total_amount,'6.05');assert.equal((await notes.get(unpriced.id)).lines[0].unit_price,null);
   const [[link]]=await pool.execute('SELECT invoice_lines FROM sales_delivery_note_invoices WHERE company_id=? AND note_id=?',[companyId,unpriced.id]);const lines=typeof link.invoice_lines==='string'?JSON.parse(link.invoice_lines):link.invoice_lines;assert.equal(lines[0].unit_price,'2.500000');
  });
  await t.test('backups validate provenance and restore invoice, note and audit links to their new identities',async()=>{
   const file=(await createDataBackupService(pool,companyId).export()).file,archive=readBackup(file);assert.equal(archive.tables.sales_delivery_note_invoices.length,4);
   for(const change of [data=>data.tables.sales_delivery_note_invoices[0].invoice_lines[0].base='999.00',data=>data.tables.sales_delivery_note_invoices[0].source_version=0]){const invalid=structuredClone(archive);delete invalid.checksum;change(invalid);assert.throws(()=>readBackup(packBackup(sealBackup(invalid))),error('BACKUP_INVALID_ACCOUNTING'));}
   const restore=createDataBackupService(pool,targetId),review=await restore.preview(file);assert.equal(review.ready,true,JSON.stringify(review.blockers));try{await restore.restore({token:review.token,request_id:randomUUID(),confirm:true});}finally{await restore.discard(review.token);}
   const targetNotes=createSalesDeliveryNoteService(pool,targetId),targetInvoices=createInvoiceService(pool,targetId),restored=(await targetNotes.list()).find(row=>row.reference===first.reference);const detail=await targetNotes.get(restored.id);assert.equal(detail.invoices.length,2);
   const active=detail.invoices.find(row=>row.status!=='void'),invoice=await targetInvoices.get(active.invoice_id);assert.notEqual(active.invoice_id,posted.invoice_id);assert.equal(invoice.sales_delivery_notes[0].note_id,restored.id);assert.equal(invoice.party_account_id,restored.customer_account_id);
   const [audit]=await pool.execute("SELECT entity_id,after_data FROM management_audit_events WHERE company_id=? AND entity_type='sales_delivery_note' AND action='invoice'",[targetId]);assert.equal(audit.length,4);assert.ok(audit.every(row=>{const value=typeof row.after_data==='string'?JSON.parse(row.after_data):row.after_data;return value.id===row.entity_id&&value.invoice_id>0;}));
  });
 }finally{
  for(const companyId of ids){
   for(const table of ['data_restores','management_requests','management_audit_events','sales_delivery_note_invoices','sales_delivery_note_lines','sales_delivery_notes','portfolio_settlements','portfolio_receipts','trade_invoice_lines','trade_invoices','journal_lines','journal_entries','company_details','accounting_exercises'])await pool.execute('DELETE FROM '+table+' WHERE company_id=?',[companyId]);
   const [accounts]=await pool.execute('SELECT id FROM accounts WHERE company_id=? ORDER BY LENGTH(code) DESC',[companyId]);for(const account of accounts)await pool.execute('DELETE FROM accounts WHERE company_id=? AND id=?',[companyId,account.id]);
   await pool.execute('DELETE FROM companies WHERE id=?',[companyId]);
  }
  await pool.end();
 }
});
