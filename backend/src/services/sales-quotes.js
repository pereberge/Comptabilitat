import {HttpError} from '../middleware/errors.js';
import {withTransaction} from '../db/transaction.js';
import {lockCompany} from './subaccounts.js';
import {id,date,fail} from './validation.js';
import {hash,requestId,text} from './invoice-validation.js';
import {normalizeSalesDeliveryNote} from './sales-delivery-notes.js';
import {purchaseLine,purchaseTotals} from '../../../shared/purchases.js';
import {emptyPartyProfile} from '../../../shared/account-party.js';
import {createCompanyService} from './companies.js';
const conflict=code=>{throw new HttpError(409,code);};
const parse=value=>typeof value==='string'?JSON.parse(value):value;
export const quoteToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
export function normalizeSalesQuote(body){
 const data=normalizeSalesDeliveryNote(body),validUntil=date(body.valid_until);
 if(validUntil<data.document_date)fail('QUOTE_VALIDITY');
 const items=new Set();
 for(const line of data.lines){
  if(!line.item_id)fail('QUOTE_ITEM_REQUIRED');
  if(items.has(line.item_id))fail('QUOTE_DUPLICATE_ITEM');items.add(line.item_id);
  try{purchaseLine(line);}catch{fail('QUOTE_PRICE_REQUIRED');}
 }
 return {...data,valid_until:validUntil};
}
export function createSalesQuoteService(pool,companyId,actor='local',{today=quoteToday}={}){
 async function details(db,target){
  const [[quote]]=await db.execute('SELECT q.*,a.code AS customer_code,a.description AS customer_name,a.party_profile AS customer_profile FROM sales_quotes q JOIN accounts a ON a.company_id=q.company_id AND a.id=q.customer_account_id WHERE q.company_id=? AND q.id=?',[companyId,id(target)]);
  if(!quote)throw new HttpError(404,'QUOTE_NOT_FOUND');
  const [lines]=await db.execute('SELECT l.*,i.code AS item_code,u.code AS unit_code FROM sales_quote_lines l JOIN purchase_items i ON i.company_id=l.company_id AND i.id=l.item_id JOIN purchase_units u ON u.company_id=i.company_id AND u.id=i.unit_id WHERE l.company_id=? AND l.document_id=? ORDER BY l.position',[companyId,quote.id]);
  return {...quote,customer_profile:parse(quote.customer_profile),customer_snapshot:parse(quote.customer_snapshot),issuer_snapshot:parse(quote.issuer_snapshot),expired:date(today())>quote.valid_until,lines,totals:purchaseTotals(lines)};
 }
 async function validateLinks(db,data){
  const [[customer]]=await db.execute("SELECT id FROM accounts WHERE company_id=? AND id=? AND kind='subaccount' AND LEFT(code,3) IN ('430','440')",[companyId,data.customer_account_id]);if(!customer)fail('SALES_DELIVERY_NOTE_CUSTOMER');
  const items=data.lines.map(line=>line.item_id),[found]=await db.execute('SELECT id FROM purchase_items WHERE company_id=? AND active=TRUE AND id IN ('+items.map(()=>'?').join(',')+')',[companyId,...items]);if(found.length!==items.length)fail('QUOTE_ITEM_REQUIRED');
 }
 async function audit(db,action,before,after){await db.execute('INSERT INTO management_audit_events(company_id,actor,action,entity_type,entity_id,before_data,after_data) VALUES (?,?,?,?,?,?,?)',[companyId,actor,action,'sales_quote',after.id,before?JSON.stringify(before):null,JSON.stringify(after)]);}
 async function operation(action,body,payload,work){
  const key=requestId(body?.request_id),digest=hash({action:'sales-quote:'+action,payload});
  try{return await withTransaction(pool,async db=>{
   await lockCompany(db,companyId);
   const [[prior]]=await db.execute('SELECT request_hash,response FROM management_requests WHERE company_id=? AND request_id=?',[companyId,key]);
   if(prior){if(prior.request_hash!==digest)conflict('REQUEST_CONFLICT');return {...parse(prior.response),replayed:true};}
   const result=await work(db,key,digest);await db.execute('INSERT INTO management_requests(company_id,request_id,request_hash,response) VALUES (?,?,?,?)',[companyId,key,digest,JSON.stringify(result)]);return result;
  });}catch(error){if(error.code==='ER_DUP_ENTRY')conflict('QUOTE_DUPLICATE');throw error;}
 }
 function unchanged(quote,version){if(!Number.isSafeInteger(version)||quote.version!==version)conflict('QUOTE_CHANGED');}
 async function transition(action,target,body){
  target=id(target);const reason=action==='cancel'?text(body?.reason,1000,true):null;
  if(action!=='cancel'&&body?.reviewed!==true)fail('QUOTE_REVIEW_REQUIRED');
  return operation(action,body,{target,version:body.version,reason},async db=>{
   const before=await details(db,target);unchanged(before,body.version);
   if(before.status==='cancelled')conflict('QUOTE_CANCELLED');
   if(action==='confirm'&&before.status!=='draft'||action==='accept'&&before.status!=='confirmed')conflict('QUOTE_STATUS');
   const day=date(today());
   if(action!=='cancel'&&(day<before.document_date||day>before.valid_until))conflict('QUOTE_EXPIRED');
   if(action==='confirm'){
    await validateLinks(db,before);
    const customer={...emptyPartyProfile(),name:before.customer_name,...before.customer_profile};
    const issuer=await createCompanyService(pool).getCompany(companyId,db);
    await db.execute("UPDATE sales_quotes SET status='confirmed',confirmed_by=?,customer_snapshot=?,issuer_snapshot=?,version=version+1 WHERE company_id=? AND id=?",[actor,JSON.stringify(customer),JSON.stringify(issuer),companyId,target]);
   }else if(action==='accept')await db.execute("UPDATE sales_quotes SET status='accepted',accepted_on=?,accepted_by=?,version=version+1 WHERE company_id=? AND id=?",[day,actor,companyId,target]);
   else await db.execute("UPDATE sales_quotes SET status='cancelled',cancel_reason=?,version=version+1 WHERE company_id=? AND id=?",[reason,companyId,target]);
   const result=await details(db,target);await audit(db,action,before,result);return result;
  });
 }
 return {
  async list(query={}){
   const params=[companyId];let where='q.company_id=?';
   if(query.status!==undefined){if(!['draft','confirmed','accepted','cancelled'].includes(query.status))fail('QUOTE_FILTER');where+=' AND q.status=?';params.push(query.status);}
   if(query.customer_account_id){where+=' AND q.customer_account_id=?';params.push(id(query.customer_account_id));}
   if(query.from){where+=' AND q.document_date>=?';params.push(date(query.from));}if(query.to){where+=' AND q.document_date<=?';params.push(date(query.to));}if(query.from&&query.to&&query.from>query.to)fail('QUOTE_FILTER');
   const [rows]=await pool.execute(`SELECT q.*,a.code AS customer_code,a.description AS customer_name,(SELECT COUNT(*) FROM sales_quote_lines l WHERE l.company_id=q.company_id AND l.document_id=q.id) AS line_count FROM sales_quotes q JOIN accounts a ON a.company_id=q.company_id AND a.id=q.customer_account_id WHERE ${where} ORDER BY q.document_date DESC,q.id DESC`,params);
   const [lines]=await pool.execute('SELECT l.document_id,l.quantity,l.unit_price,l.discount_rate,l.tax_rate FROM sales_quote_lines l JOIN sales_quotes q ON q.company_id=l.company_id AND q.id=l.document_id WHERE '+where,params);const grouped=new Map();for(const line of lines){if(!grouped.has(line.document_id))grouped.set(line.document_id,[]);grouped.get(line.document_id).push(line);}
   const day=date(today());return rows.map(row=>({...row,customer_snapshot:parse(row.customer_snapshot),issuer_snapshot:parse(row.issuer_snapshot),expired:day>row.valid_until,totals:purchaseTotals(grouped.get(row.id)||[])}));
  },
  get:target=>withTransaction(pool,db=>details(db,target)),
  async save(target,body){
   target=target==null?null:id(target);const data=normalizeSalesQuote(body);
   return operation('save',body,{target,data,version:target?body.version:null},async(db,key,digest)=>{
    const before=target?await details(db,target):null;let quoteId=target;
    if(before){unchanged(before,body.version);if(before.status!=='draft')conflict('QUOTE_NOT_DRAFT');}
    await validateLinks(db,data);
    if(before){await db.execute('UPDATE sales_quotes SET customer_account_id=?,reference=?,document_date=?,valid_until=?,notes=?,version=version+1 WHERE company_id=? AND id=?',[data.customer_account_id,data.reference,data.document_date,data.valid_until,data.notes,companyId,target]);await db.execute('DELETE FROM sales_quote_lines WHERE company_id=? AND document_id=?',[companyId,target]);}
    else{const [row]=await db.execute('INSERT INTO sales_quotes(company_id,customer_account_id,reference,document_date,valid_until,notes,created_by,request_id,request_hash) VALUES (?,?,?,?,?,?,?,?,?)',[companyId,data.customer_account_id,data.reference,data.document_date,data.valid_until,data.notes,actor,key,digest]);quoteId=row.insertId;}
    for(const line of data.lines)await db.execute('INSERT INTO sales_quote_lines(company_id,document_id,position,item_id,description,quantity,unit_price,discount_rate,tax_rate) VALUES (?,?,?,?,?,?,?,?,?)',[companyId,quoteId,line.position,line.item_id,line.description,line.quantity,line.unit_price,line.discount_rate,line.tax_rate]);
    const result=await details(db,quoteId);await audit(db,before?'update':'create',before,result);return result;
   });
  },
  confirm:(target,body)=>transition('confirm',target,body),
  accept:(target,body)=>transition('accept',target,body),
  cancel:(target,body)=>transition('cancel',target,body),
 };
}
