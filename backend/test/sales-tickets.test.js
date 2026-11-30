import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSalesTicket,salesTicketSelection} from '../src/services/sales-tickets.js';
const body=()=>({customer_account_id:1,reference:'T-1',document_date:'2026-11-28',lines:[{description:'Article',quantity:'2.5',unit_price:'3.1',discount_rate:'10',tax_rate:'21'}]});
test('tickets require a customer and complete prices, preserving exact amounts',()=>{
 const ticket=normalizeSalesTicket(body());assert.equal(ticket.lines[0].unit_price,'3.100000');assert.equal(ticket.lines[0].quantity,'2.500000');
 for(const customer of [undefined,null,'',0])assert.throws(()=>normalizeSalesTicket({...body(),customer_account_id:customer}));
 for(const price of [undefined,null,'','-1','1.1234567']){const invalid=body();invalid.lines[0].unit_price=price;assert.throws(()=>normalizeSalesTicket(invalid));}
});
test('ticket selection rejects duplicates and stale or invalid version formats',()=>{
 const data={reference:'A-1',document_date:'2026-11-28',tickets:[{id:2,version:1},{id:1,version:2}]};
 assert.deepEqual(salesTicketSelection(data).tickets,[{id:1,version:2},{id:2,version:1}]);
 for(const tickets of [[],[{id:1,version:0}],[{id:1,version:1},{id:1,version:1}],Array.from({length:101},(_,i)=>({id:i+1,version:1}))])assert.throws(()=>salesTicketSelection({...data,tickets}));
});
