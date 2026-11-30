import test from 'node:test';
import assert from 'node:assert/strict';
import {salesInvoiceSelection} from '../src/services/sales-delivery-invoicing.js';

test('sales invoice selection normalizes order, versions and precise missing prices',()=>{
 assert.deepEqual(salesInvoiceSelection({exercise_id:'2',notes:[{id:'4',version:2},{id:1,version:3}],prices:[{line_id:'7',unit_price:'10,123456'}]}),{exercise_id:2,notes:[{id:1,version:3},{id:4,version:2}],prices:[{line_id:7,unit_price:'10.123456'}]});
});
test('sales invoice selection rejects duplicate, missing, oversized and malformed input',()=>{
 const base={exercise_id:2,notes:[{id:1,version:2}]};
 for(const change of [{notes:[]},{notes:[{id:1,version:2},{id:1,version:2}]},{notes:[{id:1,version:'2'}]},{notes:[null]},{notes:Array(41).fill({id:1,version:2})},{prices:[{line_id:1,unit_price:'-1'}]},{prices:[{line_id:1,unit_price:'1.0000001'}]},{prices:[null]},{prices:[{line_id:1,unit_price:'1'},{line_id:1,unit_price:'2'}]},{prices:{}}])assert.throws(()=>salesInvoiceSelection({...base,...change}));
});
