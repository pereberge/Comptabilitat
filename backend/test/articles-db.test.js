import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {createPurchaseService} from '../src/services/purchases.js';
import {requiredPermission} from '../src/middleware/access.js';

test('article catalog: atomic units, retries and company isolation',{skip:process.env.TEST_MYSQL!=='1'},async t=>{
 const pool=mysql.createPool(config.database),ids=[];
 const body=(code,extra={})=>({code,description:'Synthetic article',request_id:randomUUID(),...extra});
 try{
  for(let i=0;i<2;i++){const [row]=await pool.execute('INSERT INTO companies(name) VALUES (?)',['Synthetic articles '+randomUUID()]);ids.push(row.insertId);}
  const service=createPurchaseService(pool,ids[0]),foreign=createPurchaseService(pool,ids[1]);let first,kg;
  await t.test('default unit is created once with the article and retries are idempotent',async()=>{
   const request=body('A');first=await service.createItem(request);
   assert.equal((await service.createItem(request)).id,first.id);
   assert.equal((await service.createItem(body('B'))).unit_id,first.unit_id);
   const catalog=await service.items();assert.equal(catalog.units.length,1);assert.equal(catalog.units[0].code,'u');assert.equal(catalog.items.length,2);
   assert.deepEqual(Object.keys(catalog).sort(),['items','units']);
  });
  await t.test('unit is optional and custom units remain compatible with existing selectors',async()=>{
   kg=await service.createItem(body('KG',{unit:{code:'kg',name:'Quilograms',dimension:'mass'}}));
   assert.equal((await service.createItem(body('KG2',{unit_id:kg.unit_id}))).unit_id,kg.unit_id);
   const box=await service.createItem(body('BOX',{unit:{code:'box',name:'Caixa',dimension:'mass',base_unit_id:kg.unit_id,conversion_factor:'2.5'}}));
   assert.equal((await service.items()).units.find(unit=>unit.id===box.unit_id).conversion_factor,'2.500000000');
  });
  await t.test('foreign units and conflicting definitions are rejected',async()=>{
   const alien=await foreign.createItem(body('ALIEN'));
   await assert.rejects(service.createItem(body('BAD',{unit_id:alien.unit_id})),{code:'PURCHASE_INVALID_UNIT'});
   await assert.rejects(service.createItem(body('BAD',{unit:{code:'kg',name:'Other',dimension:'mass'}})),{code:'PURCHASE_INVALID_UNIT'});
   await assert.rejects(service.createItem(body('BAD',{unit:{code:'foreign-base',name:'Other',dimension:'unit',base_unit_id:alien.unit_id,conversion_factor:'2'}})),{code:'PURCHASE_INVALID_UNIT'});
   assert.equal((await foreign.items()).items.length,1);
  });
  await t.test('duplicate article rolls back its new unit, audit and request',async()=>{
   const before=await service.items();
   await assert.rejects(service.createItem(body('A',{unit:{code:'rollback',name:'Rollback',dimension:'unit'}})),{code:'ER_DUP_ENTRY'});
   assert.deepEqual(await service.items(),before);
  });
  await t.test('prices are exact, optional, scoped and protected from stale writes',async()=>{
   const article=await service.createItem(body('PRICED',{sales_price:'12,345678'}));assert.equal(article.sales_price,'12.345678');
   const request={sales_price:'25.5',previous_price:article.sales_price,request_id:randomUUID()};
   const updated=await service.updateItemPrice(article.id,request);assert.equal(updated.sales_price,'25.500000');
   assert.equal((await service.updateItemPrice(article.id,request)).sales_price,'25.500000');
   await assert.rejects(service.updateItemPrice(article.id,{...request,sales_price:'30',request_id:randomUUID()}),{code:'ARTICLE_PRICE_CHANGED'});
   await assert.rejects(foreign.updateItemPrice(article.id,{...request,request_id:randomUUID()}),{code:'PURCHASE_INVALID_ITEM'});
   await assert.rejects(service.updateItemPrice(article.id,{...request,sales_price:'-1',request_id:randomUUID()}),{code:'ARTICLE_INVALID_PRICE'});
   await assert.rejects(service.createItem(body('INVALID-PRICE',{sales_price:'1.1234567'})),{code:'ARTICLE_INVALID_PRICE'});
   await service.updateItemPrice(article.id,{sales_price:'',previous_price:'25.500000',request_id:randomUUID()});
   assert.equal((await service.items()).items.find(item=>item.id===article.id).sales_price,null);
   assert.equal((await service.items()).items.find(item=>item.id===first.id).sales_price,null);
  });
  await t.test('VAT is editable with concurrency protection and CSV imports are atomic and idempotent',async()=>{
   const item=await service.createItem(body('VAT-ZERO',{tax_rate:'0',sales_price:'3'}));assert.equal(item.tax_rate,'0.00');
   const changed=await service.updateItemPrice(item.id,{sales_price:'3',previous_price:'3.000000',tax_rate:'10',previous_tax_rate:'0',request_id:randomUUID()});assert.equal(changed.tax_rate,'10.00');await assert.rejects(service.updateItemPrice(item.id,{sales_price:'3',previous_price:'3.000000',tax_rate:'4',previous_tax_rate:'0',request_id:randomUUID()}),{code:'ARTICLE_PRICE_CHANGED'});
   const csv='code;description;tax_rate;sales_price;unit_code\nCSV-A;Imported;4;12.345678;u\nCSV-B;Zero VAT;0;;u',preview=await service.previewItemImport({csv});assert.equal(preview.ready,true);const request={csv,reviewed:true,source_hash:preview.source_hash,request_id:randomUUID()};assert.equal((await service.importItems(request)).imported,2);assert.equal((await service.importItems(request)).replayed,true);const imported=(await service.items()).items.find(row=>row.code==='CSV-A');assert.equal(imported.tax_rate,'4.00');assert.equal(imported.sales_price,'12.345678');assert.equal((await service.previewItemImport({csv})).ready,false);
   const bad=await service.previewItemImport({csv:'code;description;tax_rate;unit_code\nBAD;Bad;21;foreign-unit'});assert.equal(bad.rows[0].error,'PURCHASE_INVALID_UNIT');
   const supplier=await service.previewItemImport({csv:'code;description;tax_rate;supplier_account_code;supplier_code\nBAD-SUPPLIER;Bad;21;40000001;REF'});assert.equal(supplier.rows[0].error,'ARTICLE_CSV_SUPPLIER');
   const stale=await service.previewItemImport({csv:'code;description;tax_rate\nSTALE;Old;21'});await service.createItem(body('CONCURRENT'));await assert.rejects(service.importItems({csv:'code;description;tax_rate\nSTALE;Old;21',source_hash:stale.source_hash,reviewed:true,request_id:randomUUID()}),{code:'ARTICLE_IMPORT_CHANGED'});
   const rollbackCsv='code;description;tax_rate\nROLL-A;First;10\nROLL-B;Second;4',ready=await service.previewItemImport({csv:rollbackCsv}),count=(await service.items()).items.length;let inserts=0;
   const wrapped={async getConnection(){const connection=await pool.getConnection();return new Proxy(connection,{get(object,key){if(key==='execute')return(sql,...args)=>{if(sql.startsWith('INSERT INTO purchase_items')&&++inserts===2)throw Object.assign(new Error('Synthetic failure'),{code:'SYNTHETIC_FAILURE'});return object.execute(sql,...args);};const value=object[key];return typeof value==='function'?value.bind(object):value;}});}};
   await assert.rejects(createPurchaseService(wrapped,ids[0]).importItems({csv:rollbackCsv,source_hash:ready.source_hash,reviewed:true,request_id:randomUUID()}),{code:'SYNTHETIC_FAILURE'});assert.equal((await service.items()).items.length,count);
  });
  await t.test('sales and purchase writes retain their respective permissions',()=>{
   assert.equal(requiredPermission('GET','/items'),null);
   assert.equal(requiredPermission('POST','/items'),'accounting_write');
   assert.equal(requiredPermission('POST','/purchases/items'),'purchases_write');
   assert.equal(requiredPermission('POST','/items/import'),'accounting_write');assert.equal(requiredPermission('POST','/items/import/preview'),'accounting_write');assert.equal(requiredPermission('POST','/purchases/items/import'),'purchases_write');
  });
 }finally{
  for(const owner of ids){
   for(const table of ['management_requests','management_audit_events','purchase_items'])await pool.execute('DELETE FROM '+table+' WHERE company_id=?',[owner]);
   await pool.execute('DELETE FROM purchase_units WHERE company_id=? AND base_unit_id IS NOT NULL',[owner]);
   await pool.execute('DELETE FROM purchase_units WHERE company_id=?',[owner]);
   await pool.execute('DELETE FROM companies WHERE id=?',[owner]);
  }
  await pool.end();
 }
});
