import {csvTable as table} from './csv-table.js';
import {partyProfileFields,normalizePartyProfile} from './account-party.js';
import {normalizePartyPaymentProfile,emptyPartyPaymentProfile,paymentMetadataFields} from './party-payments.js';
import {partyTaxId} from './party-identity.js';
export const peopleCsvColumns=[['name','Nom'],['tax_id','NIF'],['roles','Relació'],['address','Adreça'],['postal_code','Codi postal'],['city','Població'],['province','Província'],['country','País'],['contact_person','Persona de contacte'],['phone','Telèfon'],['email','Correu electrònic'],['iban','Compte bancari IBAN'],['payment_method','Tipus de pagament'],['due_days','Dies de venciment'],['installments','Nombre de terminis'],['interval_months','Interval en mesos'],['payment_day','Dia de pagament']];
peopleCsvColumns.push(['payment_code','Codi tipus de pagament'],['payment_description','Descripció tipus de pagament'],['term_code','Codi venciment'],['term_description','Descripció venciment']);
const paymentKeys=[...Object.keys(emptyPartyPaymentProfile()),...Object.keys(paymentMetadataFields)];
export const peopleCsvHeaders=[...peopleCsvColumns,...['customer','supplier'].flatMap(role=>paymentKeys.map(key=>[role+'_'+key,(role==='customer'?'Client':'Proveïdor')+' · '+peopleCsvColumns.find(([field])=>field===key)[1]]))];
peopleCsvHeaders.push(['active','Actiu']);
const normalized=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function invalid(code='PEOPLE_CSV_INVALID'){throw new Error(code);}

function payment(values,prefix=''){
 const result={};for(const key of paymentKeys){const value=values[prefix+key]||values[key]||'';if(value==='')continue;
  if(['due_days','installments','interval_months','payment_day'].includes(key)){if(!/^\d+$/.test(value))invalid('INVALID_PARTY_PAYMENT');result[key]=Number(value);}
  else result[key]=value;
 }
 const methods={transferencia:'transfer',domiciliacio:'direct_debit',domiciliacion:'direct_debit',efectiu:'cash',efectivo:'cash',targeta:'card',tarjeta:'card',altres:'other',otros:'other'};
 result.payment_method=methods[normalized(result.payment_method||'')]||result.payment_method||'';
 return normalizePartyPaymentProfile(result);
}
export function parsePeopleCsv(text){
 if(typeof text!=='string'||text.length>500000||text.includes('\uFFFD'))invalid('PEOPLE_CSV_SIZE');
 text=text.replace(/^\uFEFF/,'');let rows;
 const aliases=new Map(peopleCsvHeaders.flatMap(([key,label])=>[[normalized(key),key],[normalized(label),key]]));
 for(const separator of [';',',','\t']){try{const candidate=table(text,separator);if(candidate[0]?.some(cell=>aliases.get(normalized(cell.trim()))==='name')){rows=candidate;break;}}catch{}}
 if(!rows||rows.length<2)invalid();if(rows.length>2001)invalid('PEOPLE_CSV_SIZE');
 const headers=rows.shift().map(cell=>aliases.get(normalized(cell.trim())));if(headers.some(key=>!key)||new Set(headers).size!==headers.length||!headers.includes('name')||!headers.includes('roles'))invalid('PEOPLE_CSV_HEADERS');
 const seen=new Set();return rows.map((cells,index)=>{
  const row=index+2;try{
   if(cells.length!==headers.length)invalid();const values=Object.fromEntries(headers.map((key,i)=>{let value=cells[i].trim();if(/^'(?:[=+@-]|0\d)/.test(value))value=value.slice(1);return [key,value];}));
   const rolesValue=normalized(values.roles),roleMap={persona:[],customer:['customer'],client:['customer'],cliente:['customer'],supplier:['supplier'],proveidor:['supplier'],proveedor:['supplier'],both:['customer','supplier'],clientiproveidor:['customer','supplier'],clienteyproveedor:['customer','supplier']};if(!Object.hasOwn(roleMap,rolesValue))invalid('PERSON_ROLES');const roles=roleMap[rolesValue];
   const profile=normalizePartyProfile(Object.fromEntries(Object.keys(partyProfileFields).map(key=>[key,values[key]||''])));profile.tax_id=partyTaxId(profile.tax_id);
   if(profile.tax_id&&seen.has(profile.tax_id))invalid('PERSON_DUPLICATE');if(profile.tax_id)seen.add(profile.tax_id);
   if(!roles.length&&paymentKeys.some(key=>values[key]||values['customer_'+key]||values['supplier_'+key]))invalid('PEOPLE_CSV_PAYMENT_ROLE');
   const payments=Object.fromEntries(roles.map(role=>[role,payment(values,role+'_')]));
   for(const role of ['customer','supplier'])if(!roles.includes(role)&&paymentKeys.some(key=>values[role+'_'+key]))invalid('PEOPLE_CSV_PAYMENT_ROLE');
   const activeValue=normalized(values.active||'1');
   if(!['1','0','si','no','true','false'].includes(activeValue))invalid('PERSON_ACTIVE');
   return {row,profile,roles,payments,active:['1','si','true'].includes(activeValue)};
  }catch(error){return {row,error:error.message};}
 });
}
