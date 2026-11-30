import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeSalesQuote} from '../src/services/sales-quotes.js';
const body=()=>({customer_account_id:1,reference:'P-1',document_date:'2026-11-01',valid_until:'2026-11-30',lines:[{item_id:1,description:'Article',quantity:'2.5',unit_price:'3.1',discount_rate:'10',tax_rate:'21'}]});
test('quotes require expiry, customer, articles and exact prices',()=>{
 const result=normalizeSalesQuote(body());assert.equal(result.valid_until,'2026-11-30');assert.equal(result.lines[0].unit_price,'3.100000');assert.equal(result.lines[0].quantity,'2.500000');
 for(const patch of [{valid_until:'2026-10-31'},{valid_until:'2026-02-30'},{valid_until:undefined},{customer_account_id:null}])assert.throws(()=>normalizeSalesQuote({...body(),...patch}));
 for(const patch of [{item_id:null},{unit_price:null},{unit_price:'-1'},{quantity:'0'}]){const value=body();Object.assign(value.lines[0],patch);assert.throws(()=>normalizeSalesQuote(value));}
 const duplicate=body();duplicate.lines.push({...duplicate.lines[0]});assert.throws(()=>normalizeSalesQuote(duplicate),{code:'QUOTE_DUPLICATE_ITEM'});
});
