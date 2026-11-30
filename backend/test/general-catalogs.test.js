import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {normalizeGeneralRecord,generalCatalogs} from '../../shared/general-tables.js';
import {createGeneralCatalogService} from '../src/services/general-catalogs.js';
import {centralTables} from '../src/services/company-database-provision.js';
import {requiredPermission} from '../src/middleware/access.js';
import {companyScope} from '../src/middleware/company-scope.js';
import {createApp} from '../src/app.js';

test('general reference data validates codes, exact days and postal codes with leading zeros',()=>{
 assert.deepEqual(normalizeGeneralRecord('payment-methods',{code:' tr-01 ',description:' Transferència '}),{code:'TR-01',description:'Transferència',method:'other'});
 assert.equal(normalizeGeneralRecord('payment-methods',{code:'BANK',description:'Bank payment',method:'direct_debit'}).method,'direct_debit');assert.throws(()=>normalizeGeneralRecord('payment-methods',{code:'BANK',description:'Invalid',method:'invalid'}));
 assert.deepEqual(normalizeGeneralRecord('payment-terms',{code:'0D',days:0,description:'Al comptat'}),{code:'0D',days:0,description:'Al comptat'});
 const place=normalizeGeneralRecord('postal-codes',{postal_code:' 08001 ',city:'Barcelona',country:'Espanya'});assert.equal(place.postal_code,'08001');assert.equal(place.province,'');
 for(const days of [-1,1.5,'30',3651,NaN])assert.throws(()=>normalizeGeneralRecord('payment-terms',{code:'X',description:'Invalid',days}),/GENERAL_TABLE_DAYS/);
 for(const code of ['', 'INVALID CODE', 'X'.repeat(21)])assert.throws(()=>normalizeGeneralRecord('payment-methods',{code,description:'Invalid'}));
 assert.throws(()=>normalizeGeneralRecord('postal-codes',{postal_code:'08001',city:'',country:'Espanya'}));assert.throws(()=>normalizeGeneralRecord('postal-codes',{postal_code:'08001',city:'City\nInjected',country:'Espanya'}));assert.throws(()=>normalizeGeneralRecord('constructor',{}));
});
test('shared catalogs are excluded from company copies and writes retain master permissions',()=>{
 const migration=readFileSync(new URL('../scripts/database.js',import.meta.url),'utf8');assert.ok(migration.includes("'060_general_catalogs.sql'"));
 for(const [kind,definition] of Object.entries(generalCatalogs)){assert.ok(centralTables.has(definition.table));assert.equal(requiredPermission('GET','/general-tables/'+kind),null);assert.equal(requiredPermission('POST','/general-tables/'+kind),'users_manage');}
});
test('general catalogs use the central connection without consulting company databases',async()=>{
 const queries=[],central={async execute(sql){queries.push(sql);return [[{id:1,code:'30D',days:30,description:'30 days',version:1}]];}},req={path:'/general-tables/payment-terms',get(){throw new Error('Company header must not be consulted');}};
 await companyScope(central,1,{automaticBackups:{},companyDatabases:{forCompany(){throw new Error('Tenant must not be consulted');}}})(req,{},()=>{});assert.equal((await req.generalCatalogs.list('payment-terms'))[0].days,30);assert.ok(queries[0].includes('general_payment_terms'));
 await assert.rejects(createGeneralCatalogService(central).list('users; DROP TABLE companies'),{code:'GENERAL_TABLE_NOT_FOUND'});
});
test('MySQL shared catalogs: CRUD, optimistic updates, duplicates, postal ambiguity and master-only HTTP',{skip:process.env.TEST_MYSQL!=='1'},async()=>{
 const db=await mysql.createConnection(config.database);let server;try{
  await db.beginTransaction();const service=createGeneralCatalogService(db),suffix=randomUUID().slice(0,8).toUpperCase();
  const payment=await service.save('payment-methods',{code:'TEST-'+suffix,description:'Synthetic payment'});assert.equal(payment.version,1);const updated=await service.save('payment-methods',{...payment,description:'Edited'},payment.id);assert.equal(updated.version,2);
  await assert.rejects(service.save('payment-methods',{...payment,description:'Stale'},payment.id),{code:'GENERAL_RECORD_CHANGED'});await assert.rejects(service.save('payment-methods',{code:payment.code.toLowerCase(),description:'Duplicate'}),{code:'GENERAL_RECORD_DUPLICATE'});
  const term=await service.save('payment-terms',{code:'TERM-'+suffix,days:30,description:'Synthetic term'});assert.equal(term.days,30);const zero=await service.save('payment-terms',{...term,days:0},term.id);assert.equal(zero.days,0);
  const place={postal_code:'00123',city:'Synthetic city '+suffix,province:'Province',country:'Testland'},first=await service.save('postal-codes',place);assert.equal(first.postal_code,'00123');await service.save('postal-codes',{...place,city:place.city+' Other'});await service.save('postal-codes',{...place,country:'Otherland'});await assert.rejects(service.save('postal-codes',place),{code:'GENERAL_RECORD_DUPLICATE'});await assert.rejects(service.save('payment-terms',{...term,version:1},4294967295),{code:'GENERAL_RECORD_NOT_FOUND'});
  assert.equal((await service.list('postal-codes',{search:suffix})).length,3);assert.equal((await service.list('postal-codes',{search:'x'})).length,0);assert.equal((await service.list('payment-methods')).find(row=>row.code==='DIRECT_DEBIT').method,'direct_debit');
  const scope=companyScope(db,1,{automaticBackups:{}});server=createApp({},null,async(req,res,next)=>{req.user={role:req.get('X-Test-Role')==='master'?'master':'user'};return scope(req,res,next);}).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port+'/api/general-tables';
  for(const kind of Object.keys(generalCatalogs)){const response=await fetch(base+'/'+kind,{headers:{'X-Company-Id':'invalid'}});assert.equal(response.status,200);}
  const options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'HTTP-'+suffix,description:'HTTP payment'})};assert.equal((await fetch(base+'/payment-methods',options)).status,403);assert.equal((await fetch(base+'/payment-methods',{...options,headers:{...options.headers,'X-Test-Role':'master'}})).status,201);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.rollback();await db.end();}
});
