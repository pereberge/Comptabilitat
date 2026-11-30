import {accountPartyType,partyProfileFields} from '../../../shared/account-party.js';
import {partyTaxId} from '../../../shared/party-identity.js';
import {peopleCsvColumns,peopleCsvHeaders} from '../../../shared/people-csv.js';
export const paymentCsvColumns=peopleCsvColumns.filter(([key])=>['iban','payment_method','due_days','installments','interval_months','payment_day','payment_code','payment_description','term_code','term_description'].includes(key));
export function peopleFromAccounts(accounts){
 const groups=new Map();
 for(const account of accounts){
  const role=accountPartyType(account);if(!role)continue;
  const profile=account.party_profile||{},taxId=partyTaxId(profile.tax_id);
  const key=String(account.company_id??'')+':'+(taxId?'tax:'+taxId:'account:'+account.id);
  if(!groups.has(key))groups.set(key,{key,tax_id:taxId,roles:[],accounts:[],fields:Object.fromEntries(Object.keys(partyProfileFields).map(field=>[field,[]]))});
  const person=groups.get(key);if(!person.roles.includes(role))person.roles.push(role);person.accounts.push(account);
  for(const field of Object.keys(partyProfileFields)){
   const value=String(profile[field]||(field==='name'?account.description:'')||'').trim();
   if(value&&!person.fields[field].some(existing=>existing.toLocaleLowerCase('ca')===value.toLocaleLowerCase('ca')))person.fields[field].push(value);
  }
 }
 return [...groups.values()].map(person=>({...person,name:person.fields.name.join(' / '),conflicts:Object.entries(person.fields).filter(([field,values])=>field!=='tax_id'&&values.length>1).map(([field])=>field)})).sort((a,b)=>a.name.localeCompare(b.name,'ca'));
}
export const personRole=person=>!person.roles.length?'Persona':person.roles.length===2?'Client i proveïdor':person.roles[0]==='customer'?'Client':'Proveïdor';
export function directoryPeople(records,role='all'){
 return records.filter(record=>role==='all'||record.roles.includes(role)).map(record=>{
  const accounts=record.accounts.filter(account=>role==='all'||accountPartyType(account)===role);
  const fields=Object.fromEntries(Object.keys(partyProfileFields).map(field=>{
   const values=record.id?[record.profile[field]]:accounts.map(account=>account.party_profile?.[field]||(field==='name'?account.description:''));
   return [field,[...new Set(values.filter(Boolean))]];
  }));
  return {...record,source:record,accounts,roles:role==='all'?record.roles:[role],fields,name:fields.name.join(' / '),tax_id:partyTaxId(record.profile.tax_id)};
 }).sort((a,b)=>a.name.localeCompare(b.name,'ca'));
}
export function peopleCsvRows(people){
 const fields=Object.keys(partyProfileFields);
 return [['Nom','NIF','Relació','Comptes','Adreça','Codi postal','Població','Província','País','Persona de contacte','Telèfon','Correu electrònic','Dades diferents entre comptes',...['Client','Proveïdor'].flatMap(role=>paymentCsvColumns.map(([,label])=>role+' · '+label))],...people.map(person=>[
  person.name,person.tax_id,personRole(person),person.accounts.map(account=>account.code).join(' / '),
  ...fields.filter(field=>!['name','tax_id'].includes(field)).map(field=>person.fields[field].join(' / ')),person.conflicts.length?'Sí':'No',
  ...['customer','supplier'].flatMap(role=>paymentCsvColumns.map(([key])=>[...new Set(person.accounts.filter(account=>accountPartyType(account)===role).map(account=>account.payment_profile?.[key]).filter(value=>value!==undefined&&value!==null&&value!==''))].join(' / '))),
 ])];
}

// Exchange format shared with the people import template.
export function peopleTransferCsvRows(people){
 return [peopleCsvHeaders.map(([,label])=>label),...people.map(person=>peopleCsvHeaders.map(([key])=>{
  if(key==='active')return person.active===false?'No':'Sí';
  if(key==='roles')return personRole(person);
  if(Object.hasOwn(person.fields,key))return person.fields[key].join(' / ');
  const match=key.match(/^(customer|supplier)_(.+)$/);
  if(!match)return '';
  const values=[...new Set(person.accounts.filter(account=>accountPartyType(account)===match[1]).map(account=>account.payment_profile?.[match[2]]).filter(value=>value!==undefined&&value!==null&&value!==''))];
  return values.join(' / ');
 }))];
}
