import test from 'node:test';
import assert from 'node:assert/strict';
import {createCompanyDatabases,databaseName} from '../src/db/company-databases.js';
import {companyCopyFilter,companyDatabaseName} from '../src/services/company-database-provision.js';
import {createCompanyDatabaseContext} from '../src/services/company-database-context.js';
import {companyProfileKeys} from '../../shared/company-profile.js';

test('database registry rejects missing/unsafe routes and never falls back to the central database',async()=>{
 let route;const central={async execute(){return [route?[{database_name:route}]:[]];}};
 const created=[],registry=createCompanyDatabases(central,{database:'central'},{createPool:options=>{created.push(options);return {end:async()=>{}};}});
 await assert.rejects(registry.forCompany(1),{code:'COMPANY_DATABASE_NOT_CONFIGURED'});
 for(const name of ['central','bad; DROP TABLE companies','../other']){route=name;await assert.rejects(registry.forCompany(1));}
 route='company_1';const first=await registry.forCompany(1);assert.equal(await registry.forCompany(1),first);assert.equal(created.length,1);assert.equal(created[0].database,'company_1');
 await registry.end();assert.throws(()=>databaseName('x`'));assert.throws(()=>databaseName('a'.repeat(65)));
});

test('company copying includes only the selected company and fails on unknown unscoped tables',()=>{
 assert.deepEqual(companyCopyFilter('companies',[],85),{sql:' WHERE id=?',params:[85]});
 assert.deepEqual(companyCopyFilter('accounts',[{Field:'company_id'}],85),{sql:' WHERE company_id=?',params:[85]});
 assert.deepEqual(companyCopyFilter('schema_migrations',[],85),{sql:'',params:[]});
 assert.throws(()=>companyCopyFilter('unexpected_global_data',[],85),/UNCLASSIFIED_COMPANY_TABLE/);
});

test('company schema names use normalized tax IDs and reject missing or unsafe identities',()=>{
 assert.equal(companyDatabaseName('contabilidad',' b-175.425/49 '),'contabilidad_B17542549');
 assert.equal(companyDatabaseName('other_central','A25006107'),'other_central_A25006107');
 for(const value of ['',null,85,'  ','B123;DROP','../','B_123'])assert.throws(()=>companyDatabaseName('contabilidad',value));
 assert.throws(()=>companyDatabaseName('x'.repeat(60),'B17542549'));
 assert.throws(()=>companyDatabaseName('bad;sql','B17542549'));
});

test('changing the tax identity of an isolated company is blocked before any write',async()=>{
 const context=createCompanyDatabaseContext({},{ });
 context.getCompany=async()=>({tax_id:'B17542549'});
 await assert.rejects(context.updateCompany(85,{tax_id:'B22299945'}),{code:'COMPANY_DATABASE_TAX_ID_IMMUTABLE'});
});

function legacyCompany({duplicate='',catalogDuplicate='',failCentral=false,currentTaxId=''}={}){
 const events=[],writes=[];let taxId=currentTaxId,snapshot;
 const row=()=>({id:4,name:'Legacy company',subaccount_length:8,business_format:'general',tax_id:taxId});
 const db={
  async beginTransaction(){events.push('begin');snapshot=taxId;},
  async commit(){events.push('commit');},async rollback(){events.push('rollback');taxId=snapshot;},release(){events.push('release');},
  async execute(sql,params=[]){
   if(sql.startsWith('SELECT c.id'))return [[row()]];
   if(sql.startsWith('SELECT id FROM verifactu_records'))return [[]];
   if(sql.startsWith('SELECT company_id,tax_id FROM `central`.'))return [[{company_id:9,tax_id:catalogDuplicate}]];
   if(sql.startsWith('SELECT tax_id FROM `sibling`.'))return [[{tax_id:duplicate}]];
   if(sql.startsWith('SELECT company_id,tax_id FROM company_details'))return [[{company_id:4,tax_id:taxId}]];
   if(sql.startsWith('SELECT'))return [[{id:4}]];
   writes.push({sql,params});
   if(sql.startsWith('INSERT INTO company_details '))taxId=params[1+companyProfileKeys.indexOf('tax_id')];
   if(sql.startsWith('INSERT INTO `central`.company_details')&&failCentral)throw Error('CENTRAL_WRITE_FAILED');
   return [{affectedRows:1}];
  },
 };
 const tenant={async getConnection(){return db;}};
 const central={async execute(sql){assert.equal(sql,'SELECT DATABASE() AS name');return [[{name:'central'}]];}};
 const registry={async forCompany(id){assert.equal(Number(id),4);return tenant;},async list(){return [{company_id:4,database_name:'legacy_company_4'},{company_id:9,database_name:'sibling'}];}};
 const context=createCompanyDatabaseContext(central,registry);context.getCompany=async()=>({...row(),tax_id:''});
 return {context,events,writes,taxId:()=>taxId};
}

test('an isolated legacy company can receive its first NIF atomically without renaming its schema',async()=>{
 const fixture=legacyCompany();
 const result=await fixture.context.updateCompany(4,{name:'Legacy company',tax_id:' b 12345674 '});
 assert.equal(result.tax_id,'B12345674');assert.equal(fixture.taxId(),'B12345674');
 assert.deepEqual(fixture.events,['begin','commit','release']);
 assert.ok(fixture.writes.some(w=>w.sql.startsWith('INSERT INTO `central`.company_details')&&w.params[1]==='B12345674'));
 assert.ok(!fixture.writes.some(w=>/company_databases|CREATE DATABASE|DROP DATABASE/.test(w.sql)));
});

test('first NIF assignment checks both central and live sibling profiles before writing',async()=>{
 for(const options of [{duplicate:'B-123.456/74'},{catalogDuplicate:'B12345674'}]){
  const fixture=legacyCompany(options);
  await assert.rejects(fixture.context.updateCompany(4,{name:'Legacy company',tax_id:'B12345674'}),{code:'COMPANY_TAX_ID_DUPLICATE'});
  assert.deepEqual(fixture.writes,[]);assert.deepEqual(fixture.events,['begin','rollback','release']);
 }
});

test('a central synchronization failure rolls back the first NIF assignment',async()=>{
 const fixture=legacyCompany({failCentral:true});
 await assert.rejects(fixture.context.updateCompany(4,{name:'Legacy company',tax_id:'B12345674'}),/CENTRAL_WRITE_FAILED/);
 assert.equal(fixture.taxId(),'');assert.deepEqual(fixture.events,['begin','rollback','release']);
});

test('a concurrent first NIF assignment cannot replace an identity assigned in the meantime',async()=>{
 const fixture=legacyCompany({currentTaxId:'B22299945'});
 await assert.rejects(fixture.context.updateCompany(4,{name:'Legacy company',tax_id:'B12345674'}),{code:'COMPANY_DATABASE_TAX_ID_IMMUTABLE'});
 assert.deepEqual(fixture.writes,[]);
});
