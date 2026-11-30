import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {createCompanyService} from '../src/services/companies.js';
import {createAccountingService} from '../src/services/accounting.js';
import {createPurchaseService} from '../src/services/purchases.js';
import {createSalesTicketService} from '../src/services/sales-tickets.js';
import {createSalesDeliveryNoteService} from '../src/services/sales-delivery-notes.js';
import {createSalesDeliveryInvoicingService} from '../src/services/sales-delivery-invoicing.js';
import {createDataBackupService} from '../src/services/data-backup.js';
import {createContextService} from '../src/services/context.js';
import {createApp} from '../src/app.js';
import {companyScope} from '../src/middleware/company-scope.js';
import {accessControl} from '../src/middleware/access.js';

test('MySQL tickets: atomic conversion, provenance, isolation, access and restore',{skip:process.env.TEST_MYSQL!=='1'},async t=>{
 const pool=mysql.createPool(config.database),ids=[];let server;
 const count=async table=>(await pool.execute('SELECT COUNT(*) AS n FROM '+table+' WHERE company_id=?',[ids[0]]))[0][0].n;
 try{
  const name='Synthetic tickets '+randomUUID();for(const value of [name,'Foreign '+name,name]){const [row]=await pool.execute('INSERT INTO companies(name,delivery_notes_enabled,sales_tickets_enabled) VALUES (?,1,1)',[value]);ids.push(row.insertId);await pool.execute("INSERT INTO accounting_exercises(company_id,name,start_date,end_date,is_default) VALUES (?,'2026','2026-01-01','2026-12-31',1)",[row.insertId]);}
  const [company,foreign,target]=ids,accounting=createAccountingService(pool,company),otherAccounting=createAccountingService(pool,foreign);
  const customer=await accounting.createAccount({code:'4300.0001',description:'Customer'}),another=await accounting.createAccount({code:'4300.0002',description:'Another customer'}),alien=await otherAccounting.createAccount({code:'4300.0001',description:'Foreign customer'});
  const item=await createPurchaseService(pool,company).createItem({code:'A',description:'Article',sales_price:'3.1',request_id:randomUUID()});
  const tickets=createSalesTicketService(pool,company,'test'),notes=createSalesDeliveryNoteService(pool,company,'test');
  const body=()=>({customer_account_id:customer.id,reference:'T-'+randomUUID(),document_date:'2026-11-28',request_id:randomUUID(),lines:[{item_id:item.id,description:'Article',quantity:'2.5',unit_price:'3.1',discount_rate:'10',tax_rate:'21'}]});
  const confirm=ticket=>tickets.confirm(ticket.id,{version:ticket.version,reviewed:true,request_id:randomUUID()});
  const selection=(rows,reference='A-'+randomUUID())=>({tickets:rows.map(row=>({id:row.id,version:row.version})),reference,document_date:'2026-11-28',reviewed:true,request_id:randomUUID()});
  let first,second,delivery;
  await t.test('drafts retry safely and require own customer and item',async()=>{
   const request=body();const results=await Promise.all([tickets.save(null,request),tickets.save(null,request)]);first=results[0];assert.equal(results[1].id,first.id);assert.equal(first.totals.total,'8.45');
   await assert.rejects(tickets.save(null,{...body(),customer_account_id:alien.id}),{code:'SALES_DELIVERY_NOTE_CUSTOMER'});
   await assert.rejects(createSalesTicketService(pool,foreign).get(first.id),{code:'SALES_TICKET_NOT_FOUND'});
   const foreignItem=await createPurchaseService(pool,foreign).createItem({code:'X',description:'Foreign',request_id:randomUUID()});const invalid=body();invalid.lines[0].item_id=foreignItem.id;await assert.rejects(tickets.save(null,invalid),{code:'SALES_DELIVERY_NOTE_ITEM'});
   await assert.rejects(tickets.confirm(first.id,{version:first.version,request_id:randomUUID()}),{code:'SALES_TICKET_REVIEW_REQUIRED'});
   await assert.rejects(tickets.convert(selection([first])),{code:'SALES_TICKET_NOT_CONFIRMED'});
   first=await confirm(first);const secondBody=body();secondBody.lines[0].description='Second article';second=await confirm(await tickets.save(null,secondBody));
  });
  await t.test('conversion groups immutable source lines exactly once without posting',async()=>{
   await createPurchaseService(pool,company).updateItemPrice(item.id,{previous_price:'3.100000',sales_price:'99',request_id:randomUUID()});
   const request=selection([second,first]);const results=await Promise.all([tickets.convert(request),tickets.convert(request)]);delivery=results[0];assert.equal(results[1].note_id,delivery.note_id);assert.equal(await count('sales_delivery_notes'),1);
   const note=await notes.get(delivery.note_id);assert.equal(note.status,'draft');assert.equal(note.lines.length,2);assert.equal(note.lines[0].description,'Article');assert.equal(note.lines[1].description,'Second article');assert.equal(note.tickets.length,2);assert.equal(note.totals.total,'16.90');assert.equal(note.lines[0].unit_price,'3.100000');assert.equal((await tickets.get(first.id)).delivery_note.id,note.id);
   assert.equal(await count('journal_entries'),0);assert.equal(await count('trade_invoices'),0);assert.equal(await count('portfolio_receipts'),0);
   await assert.rejects(tickets.convert(selection([first])),cause=>['SALES_TICKET_CHANGED','SALES_TICKET_LINKED'].includes(cause.code));
   const latest=await tickets.get(first.id);await assert.rejects(tickets.cancel(first.id,{version:latest.version,reason:'Attempt',request_id:randomUUID()}),{code:'SALES_TICKET_LINKED'});
   await assert.rejects(notes.save(note.id,{...note,reference:'Changed',request_id:randomUUID()}),{code:'SALES_TICKET_NOTE_LOCKED'});
   const confirmed=await notes.confirm(note.id,{version:note.version,reviewed:true,request_id:randomUUID()});const [[year]]=await pool.execute('SELECT id FROM accounting_exercises WHERE company_id=?',[company]);
   const preview=await createSalesDeliveryInvoicingService(pool,company).preview({exercise_id:year.id,invoice_date:'2026-11-28',notes:[{id:confirmed.id,version:confirmed.version}],prices:[]});assert.equal(preview.totals.total_amount,'16.90');
  });
  await t.test('mixed customers, stale versions and earlier dates are rejected',async()=>{
   const own=await confirm(await tickets.save(null,body())),other=await confirm(await tickets.save(null,{...body(),customer_account_id:another.id}));
   await assert.rejects(tickets.convert(selection([own,other])),{code:'SALES_TICKET_CUSTOMER'});
   await assert.rejects(tickets.convert({...selection([own]),document_date:'2026-11-27'}),{code:'SALES_TICKET_DATE'});
   await assert.rejects(tickets.convert({...selection([own]),tickets:[{id:own.id,version:1}]}),{code:'SALES_TICKET_CHANGED'});
   const cancelled=await tickets.cancel(other.id,{version:other.version,reason:'Error',request_id:randomUUID()});assert.equal(cancelled.status,'cancelled');
  });
  await t.test('failure after note creation rolls back document, links, versions and audit',async()=>{
   const fresh=await confirm(await tickets.save(null,body()));const before=await Promise.all(['sales_delivery_notes','sales_ticket_delivery_notes','management_requests','management_audit_events'].map(count));
   const wrapped={async getConnection(){const connection=await pool.getConnection();return new Proxy(connection,{get(object,key){if(key==='execute')return(sql,...args)=>{if(sql.startsWith('INSERT INTO sales_ticket_delivery_notes'))throw Object.assign(new Error('Synthetic failure'),{code:'SYNTHETIC_FAILURE'});return object.execute(sql,...args);};const value=object[key];return typeof value==='function'?value.bind(object):value;}});}};
   await assert.rejects(createSalesTicketService(wrapped,company).convert(selection([fresh])),{code:'SYNTHETIC_FAILURE'});
   assert.deepEqual(await Promise.all(['sales_delivery_notes','sales_ticket_delivery_notes','management_requests','management_audit_events'].map(count)),before);assert.equal((await tickets.get(fresh.id)).version,fresh.version);
  });
  await t.test('conversion retries a deadlock without retaining rolled-back document IDs',async()=>{
   const fresh=await confirm(await tickets.save(null,body()));let failOnce=true;
   const wrapped={async getConnection(){const connection=await pool.getConnection();return new Proxy(connection,{get(object,key){if(key==='execute')return(sql,...args)=>{if(failOnce&&sql.startsWith('INSERT INTO sales_ticket_delivery_notes')){failOnce=false;throw Object.assign(new Error('Synthetic deadlock'),{code:'ER_LOCK_DEADLOCK'});}return object.execute(sql,...args);};const value=object[key];return typeof value==='function'?value.bind(object):value;}});}};
   const before=await count('sales_delivery_notes'),result=await createSalesTicketService(wrapped,company).convert(selection([fresh]));assert.equal(await count('sales_delivery_notes'),before+1);assert.equal((await tickets.get(fresh.id)).delivery_note.id,result.note_id);assert.equal((await notes.get(result.note_id)).lines.length,1);
  });
  await t.test('API enforces write and assigned-company permissions',async()=>{
   let allowed=false;const access=accessControl({current:async()=>({key:'test',role:'user',company_ids:[company],permissions:{accounting_write:allowed,purchases_read:true,purchases_write:allowed}})});
   server=createApp(createContextService(pool,company),accounting,companyScope(pool,company),access).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const url='http://127.0.0.1:'+server.address().port+'/api/sales-tickets';const options={method:'POST',headers:{'Content-Type':'application/json','X-Company-Id':String(company)},body:JSON.stringify(body())};
   assert.equal((await fetch(url,options)).status,403);allowed=true;
   const companyService=createCompanyService(pool);const disabled=await companyService.updateCompany(company,{name,delivery_notes_enabled:false,sales_tickets_enabled:false});assert.equal(disabled.sales_tickets_enabled,false);assert.equal(disabled.delivery_notes_enabled,false);
   const blocked=await fetch(url,options);assert.equal(blocked.status,409);assert.equal((await blocked.json()).error.code,'COMPANY_TICKETS_DISABLED');
   assert.equal((await fetch(url.replace('/sales-tickets','/sales-delivery-notes'),options)).status,409);assert.equal((await fetch(url.replace('/sales-tickets','/purchases/receipts'),options)).status,409);assert.equal((await fetch(url,{headers:options.headers})).status,200);
   await assert.rejects(companyService.updateCompany(company,{name,delivery_notes_enabled:false,sales_tickets_enabled:true}),{code:'INVALID_COMPANY_SALES_FEATURES'});
   await companyService.updateCompany(company,{name,delivery_notes_enabled:true,sales_tickets_enabled:true});const createdResponse=await fetch(url,options);assert.equal(createdResponse.status,201);const created=await createdResponse.json();
   const confirmation=await fetch(url+'/'+created.id+'/confirm',{...options,body:JSON.stringify({version:created.version,reviewed:true,request_id:randomUUID()})});assert.equal(confirmation.status,200);const confirmed=await confirmation.json();
   const conversion=await fetch(url+'/delivery-note',{...options,body:JSON.stringify(selection([confirmed]))});assert.equal(conversion.status,201);assert.ok((await conversion.json()).note_id);
   assert.equal((await fetch(url,{headers:{'X-Company-Id':String(foreign)}})).status,403);
  });
  await t.test('backup restore preserves source prices, IDs and prevents reconversion',async()=>{
   const exported=await createDataBackupService(pool,company).export(),restore=createDataBackupService(pool,target),preview=await restore.preview(exported.file);assert.equal(preview.ready,true,JSON.stringify(preview.blockers));
   try{await restore.restore({token:preview.token,request_id:randomUUID(),confirm:true});}finally{await restore.discard(preview.token);}
   const restored=createSalesTicketService(pool,target),rows=await restored.list(),row=rows.find(row=>row.reference===first.reference);assert.ok(row.note_id);const ticket=await restored.get(row.id);assert.equal(ticket.totals.total,'8.45');assert.notEqual(ticket.customer_account_id,customer.id);assert.notEqual(ticket.lines[0].item_id,item.id);
   const note=await createSalesDeliveryNoteService(pool,target).get(row.note_id);assert.equal(note.tickets.length,2);assert.equal(note.totals.total,'16.90');assert.equal(note.lines[1].description,'Second article');
   const [events]=await pool.execute("SELECT entity_id,after_data FROM management_audit_events WHERE company_id=? AND entity_type='sales_ticket' AND action='delivery' AND entity_id=?",[target,ticket.id]);assert.equal(events.length,1);const snapshot=typeof events[0].after_data==='string'?JSON.parse(events[0].after_data):events[0].after_data;assert.equal(snapshot.id,ticket.id);assert.equal(snapshot.customer_account_id,ticket.customer_account_id);assert.equal(snapshot.lines[0].document_id,ticket.id);assert.equal(snapshot.lines[0].item_id,ticket.lines[0].item_id);assert.equal(snapshot.delivery_note.id,note.id);
   await assert.rejects(restored.convert(selection([ticket])),{code:'SALES_TICKET_LINKED'});
  });
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  for(const company of ids){for(const table of ['data_restores','management_requests','management_audit_events','sales_ticket_delivery_notes','sales_ticket_lines','sales_tickets','sales_delivery_note_lines','sales_delivery_notes','purchase_items'])await pool.execute('DELETE FROM '+table+' WHERE company_id=?',[company]);await pool.execute('DELETE FROM purchase_units WHERE company_id=?',[company]);for(const table of ['company_logos','company_details','accounting_exercises'])await pool.execute('DELETE FROM '+table+' WHERE company_id=?',[company]);const [accounts]=await pool.execute('SELECT id FROM accounts WHERE company_id=? ORDER BY LENGTH(code) DESC',[company]);for(const account of accounts)await pool.execute('DELETE FROM accounts WHERE company_id=? AND id=?',[company,account.id]);await pool.execute('DELETE FROM companies WHERE id=?',[company]);}await pool.end();
 }
});
