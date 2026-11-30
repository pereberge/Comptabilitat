import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSalesDeliveryNote} from '../src/services/sales-delivery-notes.js';

const valid=()=>({customer_account_id:1,reference:' AV-2026-1 ',document_date:'2026-11-28',notes:' Prova ',lines:[{description:'Servei',quantity:'2,5',unit_price:'3,1',discount_rate:'10',tax_rate:'21'}]});
test('sales delivery notes normalize exact decimals and preserve unpriced lines',()=>{
 const note=normalizeSalesDeliveryNote(valid());assert.equal(note.reference,'AV-2026-1');assert.equal(note.notes,'Prova');
 assert.deepEqual(note.lines[0],{position:1,item_id:null,description:'Servei',quantity:'2.500000',unit_price:'3.100000',discount_rate:'10.00000',tax_rate:'21.00'});
 const unpriced=valid();unpriced.lines[0].unit_price='';assert.equal(normalizeSalesDeliveryNote(unpriced).lines[0].unit_price,null);
});
test('sales delivery notes reject incomplete documents, invalid quantities, precision and dates',()=>{
 for(const change of [body=>body.customer_account_id=0,body=>body.reference='',body=>body.document_date='2026-02-31',body=>body.lines=[],body=>body.lines[0]=null,body=>body.lines[0].description='',body=>body.lines[0].quantity='0',body=>body.lines[0].quantity='-1',body=>body.lines[0].unit_price='1.0000001',body=>body.lines[0].discount_rate='101',body=>body.lines[0].tax_rate='101',body=>body.lines=Array(101).fill(body.lines[0])]){
  const body=valid();change(body);assert.throws(()=>normalizeSalesDeliveryNote(body));
 }
 for(const body of [null,[],{}])assert.throws(()=>normalizeSalesDeliveryNote(body));
});
