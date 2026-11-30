import test from 'node:test';
import assert from 'node:assert/strict';
import {salesQuoteHtml,quoteFilename} from '../src/services/sales-quote-delivery.js';
import {requiredPermission} from '../src/middleware/access.js';
const quote=()=>({id:1,reference:'P/2026 <script>',document_date:'2026-11-01',valid_until:'2026-11-30',status:'draft',expired:false,notes:'<img src="https://example.test" onerror="alert(1)">',issuer_snapshot:{id:1,name:'Company & sons'},customer_snapshot:{name:'Client <script>'},lines:[{item_code:'A',description:'Article <script>',quantity:'2.500000',unit_price:'3.100000',discount_rate:'10.00000',tax_rate:'21.00'}]});
test('quote document shows deadline, quantities, exact totals and safely escaped text',()=>{
 const html=salesQuoteHtml(quote());assert.ok(html.includes('30/11/2026'));assert.ok(html.includes('ESBORRANY'));assert.ok(html.includes('2,5'));assert.ok(html.includes('3,1'));assert.ok(html.includes('8,45'));assert.ok(html.includes('Article &lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img src="https://'));assert.ok(html.includes('Content-Security-Policy'));
 const expired=salesQuoteHtml({...quote(),status:'accepted',expired:true,accepted_on:'2026-11-29'});assert.ok(expired.includes('CADUCAT'));assert.ok(expired.includes('29/11/2026'));
 const cancelled=salesQuoteHtml({...quote(),status:'cancelled',cancel_reason:'<unsafe>'});assert.ok(cancelled.includes('CANCEL·LAT'));assert.ok(cancelled.includes('&lt;unsafe&gt;'));
});
test('quote filenames are safe and preparing an email draft keeps read permissions',()=>{
 assert.match(quoteFilename(quote()),/^pressupost-[A-Za-z0-9._-]+\.pdf$/);assert.match(quoteFilename(quote(),'eml'),/^pressupost-[A-Za-z0-9._-]+\.eml$/);
 assert.equal(requiredPermission('POST','/sales-quotes/1/email-draft'),null);assert.equal(requiredPermission('POST','/sales-quotes/1/accept'),'accounting_write');
});
