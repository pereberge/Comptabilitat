import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocumentListService,listFilters,documentListHtml} from '../src/services/document-lists.js';
import {requiredPermission} from '../src/middleware/access.js';
const row=()=>({source:'invoice',id:1,exercise_id:1,direction:'received',reference:'F-1',source_name:'',document_date:'2026-11-20',party_name:'Client <script>',party_tax_id:'B12345674',party_code:'40000001',status:'posted',total_amount:'12.34',version:0});
function fixture(){let rows=[row()];const queries=[];return {queries,setRows:value=>rows=value,pool:{async execute(sql,params){queries.push({sql,params});if(sql.startsWith('SELECT * FROM ('))return [structuredClone(rows)];if(sql.includes('WHERE c.id = ?'))return [[{id:1,name:'Synthetic company',business_format:'general',subaccount_length:8}]];throw new Error('Unexpected query');}}};}
test('list filters reject unknown kinds, bad dates and unsupported filters',()=>{
 assert.equal(listFilters('factures',{undated:'true'}).undated,true);
 for(const [kind,filters]of [['unknown',{}],['constructor',{}],['factures',{from:'2026-02-30'}],['albarans',{from:'2026-02-02',to:'2026-01-01'}],['tiquets',{direction:'invalid'}],['factures',{search:['bad']}],['factures',{search:'bad\ntext'}]])assert.throws(()=>listFilters(kind,filters));
});
test('list queries scope every source to one company and exclude purchase sources without read permission',async()=>{
 const data=fixture(),service=createDocumentListService(data.pool,85);await service.list('factures',{search:'Vendor',from:'2026-01-01',undated:true});let query=data.queries.at(-1);assert.deepEqual(query.params,[85,85,'2026-01-01','Vendor']);assert.ok(!query.sql.includes('FROM purchase_invoices'));assert.ok(query.sql.includes('d.invoice_id IS NULL'));assert.ok(query.sql.includes('DATE_FORMAT'));
 await createDocumentListService(data.pool,85,{purchasesRead:true}).list('albarans',{});query=data.queries.at(-1);assert.deepEqual(query.params,[85,85]);assert.ok(query.sql.includes('FROM purchase_receipts'));assert.ok(query.sql.includes('FROM sales_delivery_notes'));
 await service.list('tiquets',{});assert.deepEqual(data.queries.at(-1).params,[85]);assert.equal(requiredPermission('POST','/document-lists/factures/email-draft'),null);assert.equal(requiredPermission('POST','/document-lists/factures/unknown'),'accounting_write');
});
test('report HTML escapes content, preserves exact amounts and records all filters',async()=>{
 const data=fixture(),report=await createDocumentListService(data.pool,1).list('factures',{search:'<unsafe>',undated:true});const html=documentListHtml(report,{name:'Company & sons'});assert.ok(html.includes('Client &lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('Company &amp; sons'));assert.ok(html.includes('&lt;unsafe&gt;'));assert.ok(html.includes('12.34'));assert.ok(html.includes('20/11/2026'));assert.ok(html.includes('Content-Security-Policy'));
});
test('PDF and EML use canonical filtered rows, keep read-only semantics and reject stale reports',async()=>{
 const data=fixture(),rendered=[],service=createDocumentListService(data.pool,1,{render:async html=>{rendered.push(html);return Buffer.from('%PDF-1.4 synthetic');}}),filters={undated:true},report=await service.list('factures',filters);
 const pdf=await service.pdf('factures',{...filters,fingerprint:report.fingerprint});assert.equal(pdf.filename,'llistat-factures-1.pdf');const mail=await service.draft('factures',{to:'test@example.test',subject:'Report',message:'Attached',filters,fingerprint:report.fingerprint});assert.ok(mail.file.toString().includes('X-Unsent: 1'));assert.ok(mail.file.toString().includes('Content-Type: application/pdf'));assert.ok(rendered[0].includes('F-1'));
 await assert.rejects(service.draft('factures',{to:'a@example.test\r\nBcc:b@example.test',subject:'Report',message:'Attached',filters,fingerprint:report.fingerprint}),{code:'INVOICE_EMAIL_ADDRESS'});assert.equal(rendered.length,2);
 data.setRows([{...row(),reference:'Changed'}]);await assert.rejects(service.pdf('factures',{...filters,fingerprint:report.fingerprint}),{code:'DOCUMENT_LIST_CHANGED'});
});
test('changes during rendering, excessive result sets and empty reports cannot produce a misleading attachment',async()=>{
 const data=fixture(),service=createDocumentListService(data.pool,1,{render:async()=>{data.setRows([{...row(),status:'void'}]);return Buffer.from('%PDF-1.4 synthetic');}}),report=await service.list('factures',{});await assert.rejects(service.pdf('factures',{fingerprint:report.fingerprint}),{code:'DOCUMENT_LIST_CHANGED'});
 data.setRows([]);await assert.rejects(service.pdf('factures',{}),{code:'DOCUMENT_LIST_EMPTY'});data.setRows(Array.from({length:5001},(_,id)=>({...row(),id:id+1})));const large=await service.list('factures',{});assert.equal(large.rows.length,5000);assert.equal(large.truncated,true);await assert.rejects(service.pdf('factures',{fingerprint:large.fingerprint}),{code:'DOCUMENT_LIST_TOO_LARGE'});
});
