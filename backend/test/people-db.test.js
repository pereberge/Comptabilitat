import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {createPeopleService} from '../src/services/people.js';
import {createAccountingService} from '../src/services/accounting.js';
import {createDataBackupService} from '../src/services/data-backup.js';
import {emptyPartyPaymentProfile} from '../../shared/party-payments.js';
import {createApp} from '../src/app.js';
import {createContextService} from '../src/services/context.js';
import {companyScope} from '../src/middleware/company-scope.js';
import {accessControl} from '../src/middleware/access.js';

test('MySQL people: shared profiles, legacy adoption, atomic writes, roles and restoration',{skip:process.env.TEST_MYSQL!=='1'},async t=>{
 const pool=mysql.createPool(config.database),ids=[];let server;
 try{
  const name='Synthetic people '+randomUUID();for(const value of [name,'Foreign '+name,name]){const [row]=await pool.execute('INSERT INTO companies(name) VALUES (?)',[value]);ids.push(row.insertId);await pool.execute("INSERT INTO accounting_exercises(company_id,name,start_date,end_date,is_default) VALUES (?,'2026','2026-01-01','2026-12-31',1)",[row.insertId]);}
  const [company,foreign,target]=ids,accounting=createAccountingService(pool,company),service=createPeopleService(pool,company,'test');
  const customer=await accounting.createAccount({code:'4300.0001',description:'Legacy',party_profile:{name:'Legacy',tax_id:'B12345674',phone:'111'},payment_profile:{...emptyPartyPaymentProfile(),due_days:20}});
  const supplier=await accounting.createAccount({code:'4000.0001',description:'Legacy',party_profile:{name:'Legacy',tax_id:'B12345674',phone:'222'},payment_profile:{...emptyPartyPaymentProfile(),due_days:45}});
  const body=(row,change={})=>({profile:{...row.profile,...change},roles:row.roles,source_hash:row.source_hash,version:row.version,anchor_account_id:row.anchor_account_id,reviewed:true,request_id:randomUUID()});
  let person,standalone;
  await t.test('existing client and supplier are adopted together with explicit review',async()=>{
   const legacy=(await service.list())[0];assert.deepEqual(legacy.conflicts,['phone']);assert.equal(legacy.id,null);
   await assert.rejects(service.save(null,{...body(legacy),reviewed:false}),{code:'PERSON_REVIEW_REQUIRED'});
   person=await service.save(null,body(legacy,{name:'Shared',phone:'333'}));assert.ok(person.id);assert.equal(person.accounts.length,2);assert.deepEqual(person.conflicts,[]);
   const c=await accounting.getAccount(customer.id),s=await accounting.getAccount(supplier.id);assert.equal(c.party_profile.phone,'333');assert.equal(s.party_profile.phone,'333');assert.equal(c.payment_profile.due_days,20);assert.equal(s.payment_profile.due_days,45);
  });
  await t.test('a person can exist without roles and later receive both accounts without a tax ID',async()=>{
   const request={profile:{name:'No fiscal identity'},roles:[],reviewed:true,request_id:randomUUID()};const results=await Promise.all([service.save(null,request),service.save(null,request)]);standalone=results[0];assert.equal(results[1].id,standalone.id);assert.equal(standalone.accounts.length,0);
   standalone=await service.save(standalone.id,{...body(standalone),roles:['customer','supplier']});assert.equal(standalone.accounts.length,2);assert.ok(standalone.accounts.some(account=>account.code.startsWith('4300')));assert.ok(standalone.accounts.some(account=>account.code.startsWith('4000')));
   await assert.rejects(service.save(standalone.id,{...body(standalone),roles:['customer']}),{code:'PERSON_KEEP_ROLES'});
  });
  await t.test('inactive person keeps identity and data when adding supplier role',async()=>{
   let row=await service.save(null,{profile:{name:'Inactive shared',tax_id:'B22297451',phone:'123'},roles:['customer'],active:false,reviewed:true,request_id:randomUUID()});
   assert.equal(row.active,false);
   row=await service.save(row.id,{...body(row),roles:['customer','supplier']});
   assert.equal(row.active,false);assert.equal(row.accounts.length,2);assert.ok(row.accounts.every(account=>account.party_profile.phone==='123'));
   const csv='name;roles;active\nInactive CSV;Persona;No',preview=await service.previewImport({csv});assert.equal(preview.ready,true);
   await service.importCsv({csv,source_hash:preview.source_hash,reviewed:true,request_id:randomUUID()});
   assert.equal((await service.list()).find(person=>person.profile.name==='Inactive CSV').active,false);
  });
  await t.test('a batch larger than 250 preserves inactive records and retries atomically',async()=>{
   const csv='name;roles;active\n'+Array.from({length:251},(_,i)=>'Batch '+i+';Persona;'+(i%2?'No':'1')).join('\n');
   const preview=await service.previewImport({csv});assert.equal(preview.ready,true);
   const request={csv,source_hash:preview.source_hash,reviewed:true,request_id:randomUUID()},result=await service.importCsv(request);assert.equal(result.imported,251);assert.equal((await service.importCsv(request)).replayed,true);
   const rows=(await service.list()).filter(row=>row.profile.name.startsWith('Batch '));assert.equal(rows.length,251);assert.equal(rows.filter(row=>!row.active).length,125);
  });
  await t.test('new accounts with an existing identity reuse the shared profile and detect stale edits',async()=>{
   const stale=person;const extra=await accounting.createAccount({code:'4400.0001',description:'Alias',party_profile:{name:'Other',tax_id:'B12345674',phone:'999'}});assert.equal(extra.party_profile.phone,'333');
   await assert.rejects(service.save(stale.id,body(stale,{phone:'444'})),{code:'PERSON_CHANGED'});
   person=(await service.list()).find(row=>row.id===person.id);assert.equal(person.accounts.length,3);
   await accounting.updateAccount(extra.id,{party_profile:extra.party_profile});
   await assert.rejects(accounting.updateAccount(extra.id,{party_profile:{...extra.party_profile,phone:'999'}}),{code:'PERSON_SHARED_PROFILE'});
   await accounting.updateAccount(customer.id,{payment_profile:{...emptyPartyPaymentProfile(),due_days:25}});
   person=await service.save(person.id,body(person,{phone:'555'}));assert.ok(person.accounts.every(account=>account.party_profile.phone==='555'));assert.equal((await accounting.getAccount(customer.id)).payment_profile.due_days,25);
  });
  await t.test('duplicate identities, foreign references and concurrent stale writes are rejected',async()=>{
   await assert.rejects(service.save(null,{profile:person.profile,roles:[],reviewed:true,request_id:randomUUID()}),{code:'PERSON_DUPLICATE'});
   await assert.rejects(createPeopleService(pool,foreign).save(person.id,body(person)),{code:'PERSON_NOT_FOUND'});
   const results=await Promise.allSettled([service.save(person.id,body(person,{city:'City A'})),service.save(person.id,body(person,{city:'City B'}))]);assert.equal(results.filter(row=>row.status==='fulfilled').length,1);assert.equal(results.find(row=>row.status==='rejected').reason.code,'PERSON_CHANGED');person=results.find(row=>row.status==='fulfilled').value;
  });
  await t.test('failure while linking rolls back person, generated accounts and audit',async()=>{
   const count=async table=>(await pool.execute('SELECT COUNT(*) AS n FROM '+table+' WHERE company_id=?',[company]))[0][0].n;
   const tables=['people','accounts','person_accounts','management_requests','management_audit_events'],before=await Promise.all(tables.map(count));
   const wrapped={async getConnection(){const connection=await pool.getConnection();return new Proxy(connection,{get(object,key){if(key==='execute')return(sql,...args)=>{if(sql.startsWith('INSERT INTO person_accounts'))throw Object.assign(new Error('Synthetic failure'),{code:'SYNTHETIC_FAILURE'});return object.execute(sql,...args);};const value=object[key];return typeof value==='function'?value.bind(object):value;}});}};
   await assert.rejects(createPeopleService(wrapped,company).save(null,{profile:{name:'Rollback'},roles:['customer','supplier'],reviewed:true,request_id:randomUUID()}),{code:'SYNTHETIC_FAILURE'});assert.deepEqual(await Promise.all(tables.map(count)),before);
  });
  await t.test('CSV previews and atomically imports bank and separate payment terms, with safe retries',async()=>{
   const csv='name;roles;tax_id;iban;payment_method;due_days;supplier_due_days\nCSV new;both;B88888888;ES9121000418450200051332;transfer;15;60';
   const preview=await service.previewImport({csv});assert.equal(preview.ready,true);const request={csv,source_hash:preview.source_hash,reviewed:true,request_id:randomUUID()},result=await service.importCsv(request);assert.equal(result.imported,1);assert.equal((await service.importCsv(request)).replayed,true);
   const person=(await service.list()).find(row=>row.profile.name==='CSV new');assert.equal(person.accounts.length,2);for(const account of person.accounts){const stored=await accounting.getAccount(account.id);assert.equal(stored.payment_profile.iban,'ES9121000418450200051332');assert.equal(stored.payment_profile.due_days,account.code.startsWith('430')?15:60);}
   assert.equal((await service.previewImport({csv})).rows[0].error,'PERSON_DUPLICATE');
   const invalid='name;roles;iban\nGood;Client;\nBad;Client;ES1234',bad=await service.previewImport({csv:invalid}),before=(await service.list()).length;assert.equal(bad.ready,false);await assert.rejects(service.importCsv({csv:invalid,source_hash:bad.source_hash,reviewed:true,request_id:randomUUID()}),{code:'PEOPLE_CSV_ERRORS'});assert.equal((await service.list()).length,before);
   const stale=await service.previewImport({csv:'name;roles\nNew stale;Client'});await service.save(null,{profile:{name:'Concurrent change'},roles:[],reviewed:true,request_id:randomUUID()});await assert.rejects(service.importCsv({csv:'name;roles\nNew stale;Client',source_hash:stale.source_hash,reviewed:true,request_id:randomUUID()}),{code:'PERSON_CHANGED'});
   const rollbackCsv='name;roles\nFirst rollback;Client\nSecond rollback;Client',ready=await service.previewImport({csv:rollbackCsv});let updates=0;const wrapped={async getConnection(){const connection=await pool.getConnection();return new Proxy(connection,{get(object,key){if(key==='execute')return(sql,...args)=>{if(sql.startsWith('UPDATE accounts SET payment_profile=')&&++updates===2)throw Object.assign(new Error('Synthetic failure'),{code:'SYNTHETIC_FAILURE'});return object.execute(sql,...args);};const value=object[key];return typeof value==='function'?value.bind(object):value;}});}};
   const count=(await service.list()).length;await assert.rejects(createPeopleService(wrapped,company).importCsv({csv:rollbackCsv,source_hash:ready.source_hash,reviewed:true,request_id:randomUUID()}),{code:'SYNTHETIC_FAILURE'});assert.equal((await service.list()).length,count);
  });
  await t.test('people edit individual payment and mandate profiles atomically without overwriting other roles',async()=>{
   const terms={...emptyPartyPaymentProfile(),payment_method:'direct_debit',due_days:10,payment_code:'BANK',payment_description:'Bank debit',term_code:'10D',term_description:'Ten days',iban:'ES9121000418450200051332'},mandate={reference:'PEOPLE-MANDATE',signed_on:'2026-01-01',sequence:'RCUR'};
   let row=await service.save(null,{profile:{name:'Payment editor'},roles:['customer','supplier'],payments:[{role:'customer',profile:terms,sepa_mandate:mandate},{role:'supplier',profile:{...emptyPartyPaymentProfile(),due_days:60}}],reviewed:true,request_id:randomUUID()});const client=row.accounts.find(account=>account.code.startsWith('430')),supplier=row.accounts.find(account=>account.code.startsWith('400'));assert.equal(client.payment_profile.payment_code,'BANK');assert.equal(client.sepa_mandate.reference,mandate.reference);
   row=await service.save(row.id,{...body(row),payments:[{account_id:client.id,previous_profile:client.payment_profile,profile:{...terms,due_days:20},previous_sepa_mandate:mandate,sepa_mandate:{...mandate,reference:'UPDATED'}}]});assert.equal((await accounting.getAccount(supplier.id)).payment_profile.due_days,60);assert.equal((await accounting.getAccount(client.id)).sepa_mandate.reference,'UPDATED');
   const current=row.accounts.find(account=>account.id===client.id);await accounting.updateAccount(client.id,{payment_profile:{...current.payment_profile,due_days:25}});await assert.rejects(service.save(row.id,{...body(row),payments:[{account_id:client.id,profile:terms,previous_profile:current.payment_profile}]}),{code:'PERSON_PAYMENT_CHANGED'});
   await assert.rejects(service.save(row.id,{...body(row),payments:[{account_id:customer.id,profile:terms,previous_profile:terms}]}),{code:'INVALID_PARTY_ACCOUNT'});
   const fresh=(await service.list()).find(person=>person.id===row.id);let updates=0;const wrapped={async getConnection(){const connection=await pool.getConnection();return new Proxy(connection,{get(object,key){if(key==='execute')return(sql,...args)=>{if(sql.startsWith('UPDATE accounts SET payment_profile=')&&++updates===2)throw Object.assign(new Error('Synthetic failure'),{code:'SYNTHETIC_FAILURE'});return object.execute(sql,...args);};const value=object[key];return typeof value==='function'?value.bind(object):value;}});}};
   const edits=fresh.accounts.map(account=>({account_id:account.id,previous_profile:account.payment_profile,profile:{...account.payment_profile,due_days:99}}));await assert.rejects(createPeopleService(wrapped,company).save(row.id,{...body(fresh),payments:edits}),{code:'SYNTHETIC_FAILURE'});assert.equal((await accounting.getAccount(client.id)).payment_profile.due_days,25);assert.equal((await service.list()).find(person=>person.id===row.id).version,fresh.version);
  });
  await t.test('API protects writes and enforces assigned companies',async()=>{
   let allowed=false;const access=accessControl({current:async()=>({key:'test',role:'user',company_ids:[company],permissions:{accounting_write:allowed}})});server=createApp(createContextService(pool,company),accounting,companyScope(pool,company),access).listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
   const url='http://127.0.0.1:'+server.address().port+'/api/people',options={method:'POST',headers:{'Content-Type':'application/json','X-Company-Id':String(company)},body:JSON.stringify({profile:{name:'API person'},roles:[],reviewed:true,request_id:randomUUID()})};
   assert.equal((await fetch(url,options)).status,403);assert.equal((await fetch(url+'/import/preview',{...options,body:JSON.stringify({csv:'name;roles\nHTTP;Client'})})).status,403);allowed=true;assert.equal((await fetch(url,options)).status,201);assert.equal((await fetch(url+'/import/preview',{...options,body:JSON.stringify({csv:'name;roles\nHTTP;Client'})})).status,200);assert.equal((await fetch(url,{headers:{'X-Company-Id':String(foreign)}})).status,403);
  });
  await t.test('backups restore canonical profiles, linked accounts and audit IDs',async()=>{
   const backup=await createDataBackupService(pool,company).export(),restore=createDataBackupService(pool,target),preview=await restore.preview(backup.file);assert.equal(preview.ready,true,JSON.stringify(preview.blockers));try{await restore.restore({token:preview.token,request_id:randomUUID(),confirm:true});}finally{await restore.discard(preview.token);}
   const rows=await createPeopleService(pool,target).list(),restored=rows.find(row=>row.profile.tax_id==='B12345674');assert.equal(rows.find(row=>row.profile.name==='Inactive shared').active,false);assert.equal(rows.find(row=>row.profile.name==='Inactive CSV').active,false);assert.ok(restored);assert.notEqual(restored.id,person.id);assert.equal(restored.accounts.length,3);assert.ok(restored.accounts.every(account=>account.party_profile.phone==='555'));assert.equal(rows.find(row=>row.profile.name==='No fiscal identity').accounts.length,2);
   const [events]=await pool.execute("SELECT entity_id,after_data FROM management_audit_events WHERE company_id=? AND entity_type='person' AND entity_id=?",[target,restored.id]);assert.ok(events.length);const snapshot=typeof events[0].after_data==='string'?JSON.parse(events[0].after_data):events[0].after_data;assert.equal(snapshot.id,restored.id);assert.ok(snapshot.accounts.every(account=>restored.accounts.some(current=>current.id===account.id)));
  });
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));for(const company of ids){for(const table of ['data_restores','management_requests','management_audit_events','person_accounts','people','company_logos','company_details','accounting_exercises'])await pool.execute('DELETE FROM '+table+' WHERE company_id=?',[company]);const [accounts]=await pool.execute('SELECT id FROM accounts WHERE company_id=? ORDER BY LENGTH(code) DESC',[company]);for(const account of accounts)await pool.execute('DELETE FROM accounts WHERE company_id=? AND id=?',[company,account.id]);await pool.execute('DELETE FROM companies WHERE id=?',[company]);}await pool.end();
 }
});
