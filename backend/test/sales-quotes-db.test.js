import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {createSalesQuoteDeliveryService} from '../src/services/sales-quote-delivery.js';
import {createSalesQuoteService} from '../src/services/sales-quotes.js';
import {createAccountingService} from '../src/services/accounting.js';
import {createPurchaseService} from '../src/services/purchases.js';
import {createDataBackupService} from '../src/services/data-backup.js';
import {createApp} from '../src/app.js';
import {createContextService} from '../src/services/context.js';
import {companyScope} from '../src/middleware/company-scope.js';
import {accessControl} from '../src/middleware/access.js';

test('MySQL quotes: expiry, snapshots, ownership, atomicity and restore',{skip:process.env.TEST_MYSQL!=='1'},async t=>{
 const pool=mysql.createPool(config.database),ids=[];let server,day='2026-11-29';
 try{
  const name='Synthetic quotes '+randomUUID();for(const value of [name,'Foreign '+name,name]){const [row]=await pool.execute('INSERT INTO companies(name) VALUES (?)',[value]);ids.push(row.insertId);await pool.execute("INSERT INTO accounting_exercises(company_id,name,start_date,end_date,is_default) VALUES (?,'2026','2026-01-01','2026-12-31',1)",[row.insertId]);}
  const [company,foreign,target]=ids,accounting=createAccountingService(pool,company),otherAccounting=createAccountingService(pool,foreign),catalog=createPurchaseService(pool,company);
  const customer=await accounting.createAccount({code:'4300.0001',description:'Client',party_profile:{name:'Original client',tax_id:'B12345674',email:'client@example.test'}}),alien=await otherAccounting.createAccount({code:'4300.0001',description:'Foreign'});
  const item=await catalog.createItem({code:'A',description:'Article',request_id:randomUUID()}),foreignItem=await createPurchaseService(pool,foreign).createItem({code:'X',description:'Foreign',request_id:randomUUID()});
  const service=createSalesQuoteService(pool,company,'test',{today:()=>day}),body=()=>({customer_account_id:customer.id,reference:'P-'+randomUUID(),document_date:'2026-11-01',valid_until:'2026-11-30',request_id:randomUUID(),lines:[{item_id:item.id,description:'Quoted article',quantity:'2.5',unit_price:'3.1',discount_rate:'10',tax_rate:'21'}]});
  const action=quote=>({version:quote.version,reviewed:true,request_id:randomUUID()});let quote;
  await t.test('draft creation is idempotent and rejects foreign customers and items',async()=>{
   const request=body(),results=await Promise.all([service.save(null,request),service.save(null,request)]);quote=results[0];assert.equal(results[1].id,quote.id);assert.equal(quote.totals.total,'8.45');assert.equal(quote.expired,false);
   await assert.rejects(service.save(null,{...body(),customer_account_id:alien.id}),{code:'SALES_DELIVERY_NOTE_CUSTOMER'});const invalid=body();invalid.lines[0].item_id=foreignItem.id;await assert.rejects(service.save(null,invalid),{code:'QUOTE_ITEM_REQUIRED'});
   await assert.rejects(createSalesQuoteService(pool,foreign).get(quote.id),{code:'QUOTE_NOT_FOUND'});
   await assert.rejects(service.save(null,{...body(),reference:quote.reference}),{code:'QUOTE_DUPLICATE'});
  });
  await t.test('confirmation freezes fiscal snapshots and lines, acceptance is inclusive of the final date',async()=>{
   await assert.rejects(service.confirm(quote.id,{...action(quote),reviewed:false}),{code:'QUOTE_REVIEW_REQUIRED'});quote=await service.confirm(quote.id,action(quote));assert.equal(quote.customer_snapshot.name,'Original client');assert.equal(quote.issuer_snapshot.id,company);
   await catalog.updateItemPrice(item.id,{previous_price:null,sales_price:'99',request_id:randomUUID()});assert.equal((await service.get(quote.id)).lines[0].unit_price,'3.100000');
   await accounting.updateAccount(customer.id,{party_profile:{name:'Changed client',tax_id:'B12345674',email:'new@example.test'}});assert.equal((await service.get(quote.id)).customer_snapshot.name,'Original client');
   await assert.rejects(service.save(quote.id,{...body(),version:quote.version}),{code:'QUOTE_NOT_DRAFT'});
   day='2026-11-30';const request=action(quote);quote=await service.accept(quote.id,request);assert.equal(quote.status,'accepted');assert.equal(quote.accepted_on,'2026-11-30');assert.equal((await service.accept(quote.id,request)).id,quote.id);
  });
  await t.test('expired and future quotes cannot be accepted and accepted quotes remain readable',async()=>{
   const pending=await service.confirm((await service.save(null,body())).id,{version:1,reviewed:true,request_id:randomUUID()});day='2026-12-01';await assert.rejects(service.accept(pending.id,action(pending)),{code:'QUOTE_EXPIRED'});assert.equal((await service.get(quote.id)).expired,true);
   const future=await service.save(null,{...body(),document_date:'2027-01-01',valid_until:'2027-01-31'});await assert.rejects(service.confirm(future.id,action(future)),{code:'QUOTE_EXPIRED'});day='2026-11-29';
  });
  await t.test('stale versions and a late failure leave headers, lines and audit unchanged',async()=>{
   const draft=await service.save(null,body());await assert.rejects(service.save(draft.id,{...body(),version:0}),{code:'QUOTE_CHANGED'});
   const tables=['sales_quotes','sales_quote_lines','management_requests','management_audit_events'],count=async table=>(await pool.execute('SELECT COUNT(*) AS n FROM '+table+' WHERE company_id=?',[company]))[0][0].n,before=await Promise.all(tables.map(count));
   const wrapped={async getConnection(){const connection=await pool.getConnection();return new Proxy(connection,{get(object,key){if(key==='execute')return(sql,...args)=>{if(sql.startsWith('INSERT INTO sales_quote_lines'))throw Object.assign(new Error('Synthetic failure'),{code:'SYNTHETIC_FAILURE'});return object.execute(sql,...args);};const value=object[key];return typeof value==='function'?value.bind(object):value;}});}};
   await assert.rejects(createSalesQuoteService(wrapped,company).save(null,body()),{code:'SYNTHETIC_FAILURE'});assert.deepEqual(await Promise.all(tables.map(count)),before);
   const cancelled=await service.cancel(draft.id,{version:draft.version,reason:'Correction',request_id:randomUUID()});assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.lines.length,1);
  });
  await t.test('PDF and EML preserve reviewed data, enforce validity and reject stale documents',async()=>{
   const documents=[],render=async html=>{documents.push(html);return Buffer.from('%PDF-1.4 synthetic quote');},delivery=createSalesQuoteDeliveryService(pool,company,{render,today:()=>day});
   const file=await delivery.pdf(quote.id,quote.version);assert.ok(file.filename.startsWith('pressupost-'));assert.ok(file.file.toString().startsWith('%PDF-'));assert.ok(documents[0].includes('Original client'));assert.ok(documents[0].includes('30/11/2026'));
   const mail={version:quote.version,to:'client@example.test',subject:'Pressupost',message:'Document adjunt'};const draft=await delivery.draft(quote.id,mail);assert.ok(draft.filename.endsWith('.eml'));assert.ok(draft.file.toString().includes('X-Unsent: 1'));assert.ok(draft.file.toString().includes('Content-Type: application/pdf'));assert.equal((await service.get(quote.id)).version,quote.version);
   await assert.rejects(delivery.draft(quote.id,{...mail,to:'x@example.test\r\nBcc:other@example.test'}),{code:'INVOICE_EMAIL_ADDRESS'});await assert.rejects(delivery.pdf(quote.id,1),{code:'QUOTE_CHANGED'});
   const fresh=await service.save(null,body());
   await assert.rejects(delivery.draft(fresh.id,{...mail,version:fresh.version}),{code:'QUOTE_EMAIL_NOT_READY'});assert.ok((await delivery.print(fresh.id,fresh.version)).includes('ESBORRANY'));
   day='2026-12-01';await assert.rejects(delivery.draft(quote.id,mail),{code:'QUOTE_EMAIL_NOT_READY'});assert.ok((await delivery.print(quote.id,quote.version)).includes('CADUCAT'));day='2026-11-29';
   const confirmed=await service.confirm(fresh.id,action(fresh)),racing=createSalesQuoteDeliveryService(pool,company,{today:()=>day,render:async html=>{await service.cancel(confirmed.id,{version:confirmed.version,reason:'During PDF generation',request_id:randomUUID()});return render(html);}});await assert.rejects(racing.pdf(confirmed.id,confirmed.version),{code:'QUOTE_CHANGED'});
  });
  await t.test('API protects writes and company scope independently of ticket/delivery settings',async()=>{
   let allowed=false;const access=accessControl({current:async()=>({key:'test',role:'user',company_ids:[company],permissions:{accounting_write:allowed}})});const scoped=companyScope(pool,company);server=createApp(createContextService(pool,company),accounting,async(req,res,next)=>scoped(req,res,()=>{req.salesQuoteDelivery=createSalesQuoteDeliveryService(pool,company,{today:()=>day,render:async()=>Buffer.from('%PDF-1.4 synthetic quote')});next();}),access).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
   const url='http://127.0.0.1:'+server.address().port+'/api/sales-quotes',options={method:'POST',headers:{'Content-Type':'application/json','X-Company-Id':String(company)},body:JSON.stringify(body())};assert.equal((await fetch(url,options)).status,403);
   const pdf=await fetch(url+'/'+quote.id+'/pdf?version='+quote.version,{headers:options.headers});assert.equal(pdf.status,200);assert.equal(pdf.headers.get('content-type'),'application/pdf');assert.ok(pdf.headers.get('content-disposition').includes('pressupost-'));
   const email=await fetch(url+'/'+quote.id+'/email-draft',{...options,body:JSON.stringify({version:quote.version,to:'client@example.test',subject:'Pressupost',message:'Adjunt'})});assert.equal(email.status,200);assert.ok(email.headers.get('content-type').startsWith('message/rfc822'));allowed=true;assert.equal((await fetch(url,options)).status,201);assert.equal((await fetch(url,{headers:{'X-Company-Id':String(foreign)}})).status,403);
  });
  await t.test('company backups restore prices, acceptance, snapshots and audit identity',async()=>{
   const exported=await createDataBackupService(pool,company).export(),restore=createDataBackupService(pool,target),preview=await restore.preview(exported.file);assert.equal(preview.ready,true,JSON.stringify(preview.blockers));try{await restore.restore({token:preview.token,request_id:randomUUID(),confirm:true});}finally{await restore.discard(preview.token);}
   const restoredService=createSalesQuoteService(pool,target,'test',{today:()=>day}),row=(await restoredService.list({status:'accepted'}))[0],restored=await restoredService.get(row.id);assert.notEqual(restored.id,quote.id);assert.equal(restored.totals.total,'8.45');assert.equal(restored.accepted_on,'2026-11-30');assert.equal(restored.issuer_snapshot.id,target);assert.equal(restored.customer_snapshot.name,'Original client');assert.notEqual(restored.lines[0].item_id,item.id);
   const [events]=await pool.execute("SELECT entity_id,after_data FROM management_audit_events WHERE company_id=? AND entity_type='sales_quote' AND action='accept'",[target]);const snapshot=typeof events[0].after_data==='string'?JSON.parse(events[0].after_data):events[0].after_data;assert.equal(events[0].entity_id,restored.id);assert.equal(snapshot.id,restored.id);assert.equal(snapshot.customer_account_id,restored.customer_account_id);assert.equal(snapshot.lines[0].document_id,restored.id);assert.equal(snapshot.issuer_snapshot.id,target);
   const cancelled=await restoredService.cancel(restored.id,{version:restored.version,reason:'Withdrawn accepted quote',request_id:randomUUID()});assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.accepted_on,'2026-11-30');const blocked=await restore.preview(exported.file);try{assert.equal(blocked.ready,false);assert.ok(blocked.blockers.some(row=>row.code==='quote'));}finally{await restore.discard(blocked.token);}
   for(const table of ['journal_entries','trade_invoices','portfolio_receipts'])assert.equal((await pool.execute('SELECT COUNT(*) AS n FROM '+table+' WHERE company_id=?',[company]))[0][0].n,0);
  });
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));for(const company of ids){for(const table of ['data_restores','management_requests','management_audit_events','sales_quote_lines','sales_quotes','purchase_items','purchase_units','company_logos','company_details','accounting_exercises'])await pool.execute('DELETE FROM '+table+' WHERE company_id=?',[company]);const [accounts]=await pool.execute('SELECT id FROM accounts WHERE company_id=? ORDER BY LENGTH(code) DESC',[company]);for(const account of accounts)await pool.execute('DELETE FROM accounts WHERE company_id=? AND id=?',[company,account.id]);await pool.execute('DELETE FROM companies WHERE id=?',[company]);}await pool.end();
 }
});
