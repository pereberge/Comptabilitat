import test from 'node:test';
import assert from 'node:assert/strict';
import {articlePrice,articleInvoiceBase} from '../../shared/article-prices.js';

test('article prices preserve six decimals and optional prices',()=>{
 assert.equal(articlePrice('12,345678'),'12.345678');
 assert.equal(articlePrice('0'),'0.000000');
 for(const value of [undefined,null,''])assert.equal(articlePrice(value),null);
 for(const value of ['-1','1.1234567','1e3','100000000000000',NaN,12])assert.throws(()=>articlePrice(value),/ARTICLE_INVALID_PRICE/);
});
test('invoice bases round article prices once to cents and clear an undefined price',()=>{
 assert.equal(articleInvoiceBase('12.345678'),'12.35');
 assert.equal(articleInvoiceBase('0.004999'),'0.00');
 assert.equal(articleInvoiceBase('0.005000'),'0.01');
 assert.equal(articleInvoiceBase(null),'');
});
