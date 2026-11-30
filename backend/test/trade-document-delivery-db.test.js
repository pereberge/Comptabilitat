import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {createAccountingService} from '../src/services/accounting.js';
import {createPurchaseService} from '../src/services/purchases.js';
import {createSalesDeliveryNoteService} from '../src/services/sales-delivery-notes.js';
import {createSalesTicketService} from '../src/services/sales-tickets.js';
import {createTradeDocumentDeliveryService} from '../src/services/trade-document-delivery.js';
import {createApp} from '../src/app.js';
import {companyScope} from '../src/middleware/company-scope.js';
import {accessControl} from '../src/middleware/access.js';
test('MySQL individual PDFs and email drafts preserve documents, scope and reviewed fiscal details',{skip:process.env.TEST_MYSQL!=='1'},async t=>{
 const pool=mysql.createPool(config.database),companies=[];let server;
 try{
  for(let i=0;i<2;i++){const [row]=await pool.execute('INSERT INTO companies(name,delivery_notes_enabled,sales_tickets_enabled) VALUES (?,1,1)',['Synthetic delivery '+randomUUID()]);companies.push(row.insertId);}
  const [company,foreign]=companies,accounting=createAccountingService(pool,company),purchases=createPurchaseService(pool,company),notes=createSalesDeliveryNoteService(pool,company),tickets=createSalesTicketService(pool,company);
  const customer=await accounting.createAccount({code:'4300.0001',description:'Customer',party_profile:{name:'Customer',email:'customer@example.test'}}),supplier=await accounting.createAccount({code:'4000.0001',description:'Supplier',party_profile:{name:'Supplier',email:'supplier@example.test'}}),item=await purchases.createItem({code:'ART',description:'Article',request_id:randomUUID()});
  const body=()=>({reference:'TEST-'+randomUUID(),document_date:'2026-11-20',customer_account_id:customer.id,request_id:randomUUID(),lines:[{item_id:item.id,description:'Article',quantity:'2.5',unit_price:'3.1',discount_rate:'10',tax_rate:'21',links:[]}]}),action=row=>({version:row.version,reviewed:true,request_id:randomUUID()});
  let note=await notes.save(null,body());note=await notes.confirm(note.id,action(note));let ticket=await tickets.save(null,body());ticket=await tickets.confirm(ticket.id,action(ticket));let receipt=await purchases.save('receipts',null,{...body(),supplier_account_id:supplier.id});receipt=await purchases.confirm('receipts',receipt.id,{...action(receipt),accept_differences:true});
  const rendered=[],render=async html=>{rendered.push(html);return Buffer.from('%PDF-1.4 synthetic file');},delivery=createTradeDocumentDeliveryService(pool,company,{purchasesRead:true,render});
  await t.test('all three document types attach canonical lines and recipient without writing accounting or audit',async()=>{
   const count=async table=>(await pool.execute('SELECT COUNT(*) AS n FROM '+table+' WHERE company_id=?',[company]))[0][0].n,tables=['management_requests','management_audit_events','journal_entries','portfolio_receipts'],before=await Promise.all(tables.map(count));
   for(const [kind,row,email]of [['sale_note',note,'customer@example.test'],['ticket',ticket,'customer@example.test'],['purchase_note',receipt,'supplier@example.test']]){const metadata=await delivery.get(kind,row.id);assert.equal(metadata.party_email,email);const file=await delivery.pdf(kind,row.id,metadata);assert.ok(file.file.toString().startsWith('%PDF-'));const draft=await delivery.draft(kind,row.id,{version:metadata.version,fingerprint:metadata.fingerprint,to:email,subject:'Document',message:'Adjunt'});assert.ok(draft.file.toString().includes('X-Unsent: 1'));assert.ok(rendered.at(-1).includes('8,45'));await assert.rejects(createTradeDocumentDeliveryService(pool,foreign,{purchasesRead:true,render}).get(kind,row.id));}
   assert.deepEqual(await Promise.all(tables.map(count)),before);
  });
  await t.test('profile changes before and during rendering invalidate the reviewed document',async()=>{
   const old=await delivery.get('sale_note',note.id);await accounting.updateAccount(customer.id,{party_profile:{...customer.party_profile,email:'changed@example.test'}});await assert.rejects(delivery.pdf('sale_note',note.id,old),{code:'TRADE_DOCUMENT_CHANGED'});
   const racing=createTradeDocumentDeliveryService(pool,company,{render:async html=>{await accounting.updateAccount(customer.id,{party_profile:{...customer.party_profile,phone:'123'}});return render(html);}}),fresh=await racing.get('sale_note',note.id);await assert.rejects(racing.pdf('sale_note',note.id,fresh),{code:'TRADE_DOCUMENT_CHANGED'});
  });
  await t.test('HTTP allows read-only sales email but enforces purchase permission and company access',async()=>{
   let purchasesRead=false;const access=accessControl({current:async()=>({key:'test',role:'user',company_ids:[company],permissions:{accounting_write:false,purchases_read:purchasesRead}})}),scope=companyScope(pool,company,{automaticBackups:{forCompany:()=>({})}});
   server=createApp({},null,async(req,res,next)=>scope(req,res,()=>{req.tradeDocumentDelivery=createTradeDocumentDeliveryService(pool,req.companyId,{purchasesRead:!!req.user.permissions.purchases_read,render});next();}),access).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/document-delivery',headers={'Content-Type':'application/json','X-Company-Id':String(company)};
   assert.equal((await fetch(base+'/purchase_note/'+receipt.id,{headers})).status,403);purchasesRead=true;assert.equal((await fetch(base+'/purchase_note/'+receipt.id,{headers})).status,200);
   const metadata=await delivery.get('ticket',ticket.id),email=await fetch(base+'/ticket/'+ticket.id+'/email-draft',{method:'POST',headers,body:JSON.stringify({version:metadata.version,fingerprint:metadata.fingerprint,to:'recipient@example.test',subject:'Ticket',message:'Adjunt'})});assert.equal(email.status,200);assert.ok(email.headers.get('content-type').startsWith('message/rfc822'));assert.equal((await fetch(base+'/ticket/'+ticket.id,{headers:{...headers,'X-Company-Id':String(foreign)}})).status,403);
  });
 }finally{if(server)await new Promise(resolve=>server.close(resolve));for(const company of companies){for(const table of ['management_requests','management_audit_events','sales_ticket_lines','sales_tickets','sales_delivery_note_lines','sales_delivery_notes','purchase_receipt_lines','purchase_receipts','purchase_items','purchase_units'])await pool.execute('DELETE FROM '+table+' WHERE company_id=?',[company]);const [accounts]=await pool.execute('SELECT id FROM accounts WHERE company_id=? ORDER BY LENGTH(code) DESC',[company]);for(const account of accounts)await pool.execute('DELETE FROM accounts WHERE company_id=? AND id=?',[company,account.id]);await pool.execute('DELETE FROM companies WHERE id=?',[company]);}await pool.end();}
});
