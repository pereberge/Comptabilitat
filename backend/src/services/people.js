import {randomUUID} from 'node:crypto';
import {parsePeopleCsv} from '../../../shared/people-csv.js';
import {HttpError} from '../middleware/errors.js';
import {withTransaction} from '../db/transaction.js';
import {lockCompany,nextSubaccountCode} from './subaccounts.js';
import {ensureAccount} from './account-hierarchy.js';
import {id,fail} from './validation.js';
import {hash,requestId} from './invoice-validation.js';
import {accountPartyType,emptyPartyProfile,normalizePartyProfile,partyProfileFields} from '../../../shared/account-party.js';
import {partyTaxId} from '../../../shared/party-identity.js';
import {parsePersonJson as parse} from './person-accounts.js';
import {normalizePartyPaymentProfile} from '../../../shared/party-payments.js';
import {normalizeSepaMandate} from '../../../shared/sepa.js';
const conflict=code=>{throw new HttpError(409,code);};
export function normalizePersonPayments(value){
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>100)fail('INVALID_PARTY_PAYMENT');const seen=new Set();
 return value.map(row=>{
  if(!row||typeof row!=='object')fail('INVALID_PARTY_PAYMENT');const hasAccount=row.account_id!==undefined&&row.account_id!==null,hasRole=row.role!==undefined&&row.role!==null;
  if(hasAccount===hasRole||hasRole&&!['customer','supplier'].includes(row.role))fail('INVALID_PARTY_PAYMENT');
  const key=hasAccount?'account:'+id(row.account_id):'role:'+row.role;if(seen.has(key))fail('INVALID_PARTY_PAYMENT');seen.add(key);
  try{return {...(hasAccount?{account_id:id(row.account_id),previous_profile:normalizePartyPaymentProfile(row.previous_profile??{})}:{role:row.role}),profile:normalizePartyPaymentProfile(row.profile),...(row.sepa_mandate!==undefined?{sepa_mandate:normalizeSepaMandate(row.sepa_mandate),...(hasAccount?{previous_sepa_mandate:normalizeSepaMandate(row.previous_sepa_mandate??{})}:{})}:{})};}catch(error){if(error instanceof HttpError)throw error;fail(error.message);}
 });
}
export function normalizePerson(body){
 if(!body||typeof body!=='object'||Array.isArray(body))fail('PERSON_INVALID');
 let profile;try{profile=normalizePartyProfile(body.profile);}catch(error){fail(error.message);}
 profile.tax_id=partyTaxId(profile.tax_id);
 if(!Array.isArray(body.roles)||body.roles.length>2||new Set(body.roles).size!==body.roles.length||body.roles.some(role=>!['customer','supplier'].includes(role)))fail('PERSON_ROLES');
 if(body.active!==undefined&&typeof body.active!=='boolean')fail('PERSON_ACTIVE');
 return {profile,roles:[...body.roles].sort(),...(body.active!==undefined?{active:body.active}:{})};
}
export function createPeopleService(pool,companyId,actor='local'){
 async function directory(db,personId=null){
  const [records]=await db.execute('SELECT * FROM people WHERE company_id=?'+(personId?' AND id=?':'')+' ORDER BY id',personId?[companyId,personId]:[companyId]);
  const [accounts]=await db.execute("SELECT id,company_id,code,description,kind,party_profile,payment_profile,sepa_mandate FROM accounts WHERE company_id=? AND kind='subaccount' AND LEFT(code,3) IN ('430','440','400','410')"+(personId?' AND id IN (SELECT account_id FROM person_accounts WHERE company_id=? AND person_id=?)':'')+' ORDER BY id',personId?[companyId,companyId,personId]:[companyId]);
  const [links]=await db.execute('SELECT person_id,account_id FROM person_accounts WHERE company_id=?'+(personId?' AND person_id=?':''),personId?[companyId,personId]:[companyId]);
  const byId=new Map(records.map(row=>[row.id,{id:row.id,version:row.version,active:row.active!==0,profile:parse(row.profile),accounts:[]}])),byTax=new Map(records.filter(row=>row.tax_key).map(row=>[row.tax_key,row.id])),linked=new Map(links.map(row=>[row.account_id,row.person_id])),legacy=new Map();
  for(const raw of accounts){
   const account={...raw,party_profile:parse(raw.party_profile),payment_profile:parse(raw.payment_profile),sepa_mandate:parse(raw.sepa_mandate)},tax=partyTaxId(account.party_profile?.tax_id),personId=linked.get(account.id)||byTax.get(tax);
   if(personId){byId.get(personId).accounts.push(account);continue;}
   const key=tax?'tax:'+tax:'account:'+account.id;
   if(!legacy.has(key))legacy.set(key,{id:null,version:null,active:true,profile:emptyPartyProfile(),accounts:[]});
   legacy.get(key).accounts.push(account);
  }
  return [...byId.values(),...legacy.values()].map(person=>{
   if(!person.id)for(const account of person.accounts)for(const field of Object.keys(partyProfileFields))if(!person.profile[field])person.profile[field]=account.party_profile?.[field]||(field==='name'?account.description:'');
   const conflicts=Object.keys(partyProfileFields).filter(field=>field!=='tax_id'&&new Set([person.profile[field],...person.accounts.map(account=>account.party_profile?.[field]||(field==='name'?account.description:''))].filter(Boolean).map(value=>value.trim().toLocaleLowerCase('ca'))).size>1);
   return {...person,key:person.id?'person:'+person.id:'account:'+person.accounts[0].id,anchor_account_id:person.id?null:person.accounts[0].id,roles:[...new Set(person.accounts.map(accountPartyType))].sort(),conflicts,source_hash:hash({id:person.id,version:person.version,profile:person.profile,active:person.active,accounts:person.accounts.map(({payment_profile,sepa_mandate,...account})=>account)})};
  });
 }
 async function save(target,body,connection=null,payments=null,batchRows=null){
   target=target==null?null:id(target);const data=normalizePerson(body),key=requestId(body.request_id),anchor=body.anchor_account_id==null?null:id(body.anchor_account_id);
   if(body.reviewed!==true)fail('PERSON_REVIEW_REQUIRED');
   const edits=normalizePersonPayments(body.payments),digest=hash({target,anchor,data,version:body.version??null,source_hash:body.source_hash??null,...(body.payments!==undefined?{payments:edits}:{})});
   try{const persist=async db=>{
    const settings=await lockCompany(db,companyId);
    const [[prior]]=await db.execute('SELECT request_hash,response FROM management_requests WHERE company_id=? AND request_id=?',[companyId,key]);
    if(prior){if(prior.request_hash!==digest)conflict('REQUEST_CONFLICT');return {...parse(prior.response),replayed:true};}
    const rows=batchRows||await directory(db),before=target?rows.find(row=>row.id===target):anchor?rows.find(row=>row.accounts.some(account=>account.id===anchor)):null;
    if((target||anchor)&&!before)throw new HttpError(404,'PERSON_NOT_FOUND');
    if(anchor&&before.id)conflict('PERSON_CHANGED');
    if(before&&(body.source_hash!==before.source_hash||target&&body.version!==before.version))conflict('PERSON_CHANGED');
    if(before?.roles.some(role=>!data.roles.includes(role)))fail('PERSON_KEEP_ROLES');
    for(const edit of edits){
     const account=edit.account_id?before?.accounts.find(account=>account.id===edit.account_id):null;
     if(edit.account_id&&!account||edit.role&&(!data.roles.includes(edit.role)||before?.roles.includes(edit.role)))fail('INVALID_PARTY_ACCOUNT');
     const role=account?accountPartyType(account):edit.role;if(edit.sepa_mandate&&role!=='customer')fail('INVALID_SEPA_MANDATE');
     if(account&&(hash(normalizePartyPaymentProfile(account.payment_profile||{}))!==hash(edit.previous_profile)||edit.sepa_mandate&&hash(normalizeSepaMandate(account.sepa_mandate||{}))!==hash(edit.previous_sepa_mandate)))conflict('PERSON_PAYMENT_CHANGED');
    }
    const tax=partyTaxId(data.profile.tax_id);
    if(tax&&rows.some(row=>row!==before&&partyTaxId(row.profile.tax_id)===tax))conflict('PERSON_DUPLICATE');
    let personId=target;
    if(target)await db.execute('UPDATE people SET profile=?,tax_key=?,active=?,version=version+1 WHERE company_id=? AND id=?',[JSON.stringify(data.profile),tax||null,data.active??before.active,companyId,target]);
    else{const [created]=await db.execute('INSERT INTO people(company_id,profile,tax_key,request_id,active) VALUES (?,?,?,?,?)',[companyId,JSON.stringify(data.profile),tax||null,key,data.active??true]);personId=created.insertId;}
    const associated=[...(before?.accounts||[])],createdAccounts=new Set();
    for(const role of data.roles)if(!associated.some(account=>accountPartyType(account)===role)){
     const parent=await ensureAccount(db,companyId,role==='customer'?'4300':'4000'),code=await nextSubaccountCode(db,companyId,parent,settings.subaccount_length);
     const [created]=await db.execute("INSERT INTO accounts(company_id,code,description,kind,parent_id,party_profile) VALUES (?,?,?,'subaccount',?,?)",[companyId,code,data.profile.name,parent.id,JSON.stringify(data.profile)]);
     associated.push({id:created.insertId,code,kind:'subaccount'});
     createdAccounts.add(created.insertId);
    }
    for(const account of associated){
     const [[link]]=await db.execute('SELECT person_id FROM person_accounts WHERE company_id=? AND account_id=?',[companyId,account.id]);
     if(link&&link.person_id!==personId)conflict('PERSON_CHANGED');
     if(!link)await db.execute('INSERT INTO person_accounts(company_id,person_id,account_id) VALUES (?,?,?)',[companyId,personId,account.id]);
     await db.execute('UPDATE accounts SET description=?,party_profile=? WHERE company_id=? AND id=?',[data.profile.name,JSON.stringify(data.profile),companyId,account.id]);
     if(payments)await db.execute('UPDATE accounts SET payment_profile=? WHERE company_id=? AND id=?',[JSON.stringify(payments[accountPartyType(account)]),companyId,account.id]);
     const edit=edits.find(edit=>edit.account_id===account.id||createdAccounts.has(account.id)&&edit.role===accountPartyType(account));
     if(edit){await db.execute('UPDATE accounts SET payment_profile=? WHERE company_id=? AND id=?',[JSON.stringify(edit.profile),companyId,account.id]);if(edit.sepa_mandate)await db.execute('UPDATE accounts SET sepa_mandate=? WHERE company_id=? AND id=?',[JSON.stringify(edit.sepa_mandate),companyId,account.id]);}
    }
    const result=(await directory(db,personId)).find(row=>row.id===personId);
    await db.execute('INSERT INTO management_audit_events(company_id,actor,action,entity_type,entity_id,before_data,after_data) VALUES (?,?,?,?,?,?,?)',[companyId,actor,before?'update':'create','person',personId,before?JSON.stringify(before):null,JSON.stringify(result)]);
    await db.execute('INSERT INTO management_requests(company_id,request_id,request_hash,response) VALUES (?,?,?,?)',[companyId,key,digest,JSON.stringify(result)]);return result;
   };return await (connection?persist(connection):withTransaction(pool,persist));}catch(error){if(error.code==='ER_DUP_ENTRY')conflict('PERSON_DUPLICATE');throw error;}
  }
 function csvRows(csv){try{return parsePeopleCsv(csv);}catch(error){fail(error.message);}}
 function plan(rows,existing){return rows.map(row=>row.error?row:{...row,...(row.profile.tax_id&&existing.some(person=>partyTaxId(person.profile.tax_id)===row.profile.tax_id)?{error:'PERSON_DUPLICATE'}:{})});}
 return {
  list:()=>withTransaction(pool,directory),save:(target,body)=>save(target,body),
  async previewImport(body){const rows=csvRows(body?.csv);return withTransaction(pool,async db=>{const existing=await directory(db),items=plan(rows,existing);return {rows:items,ready:items.every(row=>!row.error),source_hash:hash(existing)};});},
  async importCsv(body){
   if(body?.reviewed!==true)fail('PERSON_REVIEW_REQUIRED');const rows=csvRows(body.csv),key=requestId(body.request_id),digest=hash({kind:'people_csv',csv:body.csv,source_hash:body.source_hash});
   return withTransaction(pool,async db=>{
    await lockCompany(db,companyId);const [[prior]]=await db.execute('SELECT request_hash,response FROM management_requests WHERE company_id=? AND request_id=?',[companyId,key]);if(prior){if(prior.request_hash!==digest)conflict('REQUEST_CONFLICT');return {...parse(prior.response),replayed:true};}
    const existing=await directory(db);if(hash(existing)!==body.source_hash)conflict('PERSON_CHANGED');if(plan(rows,existing).some(row=>row.error))fail('PEOPLE_CSV_ERRORS');
    const imported=[];for(const row of rows){const result=await save(null,{profile:row.profile,roles:row.roles,active:row.active,reviewed:true,request_id:randomUUID()},db,row.payments,existing);
     existing.push(result);
     imported.push(result.id);
    }
    const response={imported:imported.length};
    await db.execute('INSERT INTO management_requests(company_id,request_id,request_hash,response) VALUES (?,?,?,?)',[companyId,key,digest,JSON.stringify(response)]);return response;
   });
  },
 };
}
