import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {invoiceEmailRequest,invoiceCopyMail} from '../src/services/invoice-email-history.js';
import {listFilters} from '../src/services/document-lists.js';
test('resend request separates transport fields and requires a valid observed counter',()=>{
 const body={to:'test@example.test',subject:'Invoice',message:'Attached',request_id:randomUUID(),confirm_resend:true,expected_send_count:2},request=invoiceEmailRequest(1,body);assert.equal(request.key,body.request_id);assert.equal(request.confirmed,true);assert.equal(request.expected,2);assert.deepEqual(request.fields,{to:body.to,subject:body.subject,message:body.message});assert.equal(request.digest,invoiceEmailRequest(1,body).digest);
 for(const change of [{expected_send_count:-1},{expected_send_count:'2'},{confirm_resend:'true'},{request_id:'invalid'}])assert.throws(()=>invoiceEmailRequest(1,{...body,...change}));
});
test('copy indicator is imposed on subject and message without modifying the original values',()=>{
 const data={to:'a@example.test',subject:'S'.repeat(200),message:'M'.repeat(6000)},before=structuredClone(data),copy=invoiceCopyMail(data,{reference:'FV-1'},true);assert.ok(copy.subject.startsWith('Còpia de l’enviament'));assert.ok(copy.message.includes('FV-1'));assert.equal(copy.subject.length,200);assert.equal(copy.message.length,6000);assert.deepEqual(data,before);assert.deepEqual(invoiceCopyMail(data,{reference:'FV-1'},false),data);
});
test('sent-only filters apply exclusively to invoice lists',()=>{
 assert.equal(listFilters('factures',{delivery:'sent'}).delivery,'sent');assert.equal(listFilters('factures',{delivery:'unsent'}).delivery,'unsent');assert.throws(()=>listFilters('tiquets',{delivery:'sent'}));assert.throws(()=>listFilters('albarans',{delivery:'sent'}));assert.throws(()=>listFilters('factures',{delivery:'other'}));
});
