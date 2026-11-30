import test from 'node:test';
import assert from 'node:assert/strict';
import {parseArticlesCsv,articleCsvColumns} from '../../shared/articles-csv.js';
import {articleTaxRate} from '../../shared/article-prices.js';
import {buildCsv} from '../../frontend/src/services/report-format.js';
test('article CSV preserves exact prices, zero VAT, units and supplier references',()=>{
 const values={code:'001',description:'Article; "Prova"',unit_code:'kg',sales_price:'12,345678',tax_rate:'0',active:'0',supplier_account_code:'40000001',supplier_code:'REF'};
 const row=parseArticlesCsv(buildCsv([articleCsvColumns.map(([,label])=>label),articleCsvColumns.map(([key])=>values[key])]))[0];assert.equal(row.error,undefined);assert.equal(row.code,'001');assert.equal(row.description,values.description);assert.equal(row.sales_price,'12.345678');assert.equal(row.tax_rate,'0.00');assert.equal(row.active,0);assert.equal(row.supplier_account_code,'40000001');
});
test('article VAT defaults maintain compatibility while invalid percentages are rejected',()=>{
 assert.equal(articleTaxRate(undefined),'21.00');assert.equal(articleTaxRate('10,5'),'10.50');assert.equal(articleTaxRate('0'),'0.00');for(const value of ['',null,'100.01','-1','21.001','1e2',21])assert.throws(()=>articleTaxRate(value),/ARTICLE_INVALID_TAX/);
});
test('CSV validates required VAT, headers, supplier pairs and duplicated codes',()=>{
 assert.throws(()=>parseArticlesCsv('code;description\nA;Name'));assert.throws(()=>parseArticlesCsv('code;description;tax_rate;unknown\nA;Name;21;x'));
 assert.equal(parseArticlesCsv('code;description;tax_rate\nA;Name;')[0].error,'ARTICLE_INVALID_TAX');assert.equal(parseArticlesCsv('code;description;tax_rate\nA;Name;21\na;Other;10')[1].error,'ARTICLE_CSV_DUPLICATE');assert.equal(parseArticlesCsv('code;description;tax_rate;supplier_code\nA;Name;21;REF')[0].error,'ARTICLE_CSV_SUPPLIER');
 assert.equal(parseArticlesCsv('code,description,tax_rate\nA,"Name, quoted",10')[0].tax_rate,'10.00');assert.throws(()=>parseArticlesCsv('a'.repeat(500001)));assert.equal(parseArticlesCsv('code;description;tax_rate\nA;Name;21;extra')[0].error,'ARTICLE_CSV_INVALID');
});
