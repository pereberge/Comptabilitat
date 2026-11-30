import {HttpError} from '../middleware/errors.js';
import {withTransaction} from '../db/transaction.js';
import {lockCompany} from './subaccounts.js';
import {id,date,fail} from './validation.js';
import {hash,requestId,text,optionalId} from './invoice-validation.js';
import {purchaseLine,purchaseTotals,purchaseLineLimits} from '../../../shared/purchases.js';
import {salesNoteInvoices,salesNoteTickets} from './sales-delivery-links.js';

const conflict=code=>{throw new HttpError(409,code);};
const parse=value=>typeof value==='string'?JSON.parse(value):value;
export function normalizeSalesDeliveryNote(body){
 if(!body||typeof body!=='object'||Array.isArray(body))fail('SALES_DELIVERY_NOTE_INVALID');
 if(!Array.isArray(body.lines)||!body.lines.length||body.lines.length>purchaseLineLimits.receipts)fail('SALES_DELIVERY_NOTE_LINES');
 return {customer_account_id:id(body.customer_account_id),reference:text(body.reference,100,true),document_date:date(body.document_date),notes:text(body.notes||'',1000),
  lines:body.lines.map((line,index)=>{
   if(!line||typeof line!=='object'||Array.isArray(line))fail('SALES_DELIVERY_NOTE_LINES');
   let amount;try{amount=purchaseLine(line,{unpriced:true});}catch{fail('SALES_DELIVERY_NOTE_AMOUNT');}
   return {position:index+1,item_id:optionalId(line.item_id),description:text(line.description,300,true),quantity:amount.quantity,unit_price:amount.unit_price,discount_rate:amount.discount_rate,tax_rate:amount.tax_rate};
  })};
}

export function createSalesDeliveryNoteService(pool,companyId,actor='local'){
 async function details(db,target,lock=false){
  const [[note]]=await db.execute(`SELECT d.*,a.code AS customer_code,a.description AS customer_name
   FROM sales_delivery_notes d JOIN accounts a ON a.company_id=d.company_id AND a.id=d.customer_account_id
   WHERE d.company_id=? AND d.id=?`+(lock?' FOR UPDATE':''),[companyId,id(target)]);
  if(!note)throw new HttpError(404,'SALES_DELIVERY_NOTE_NOT_FOUND');
  const [lines]=await db.execute('SELECT * FROM sales_delivery_note_lines WHERE company_id=? AND document_id=? ORDER BY position,id',[companyId,note.id]);
  return {...note,tickets:await salesNoteTickets(db,companyId,note.id),invoices:await salesNoteInvoices(db,companyId,note.id),lines:lines.map(line=>({...line,...purchaseLine(line,{unpriced:true})})),totals:purchaseTotals(lines)};
 }
 async function operation(action,body,payload,work,transaction=null){
  const key=requestId(body?.request_id),digest=hash({action:'sales-delivery-note:'+action,payload});
  const run=async db=>{
   await lockCompany(db,companyId);
   const [[prior]]=await db.execute('SELECT request_hash,response FROM management_requests WHERE company_id=? AND request_id=?',[companyId,key]);
   if(prior){if(prior.request_hash!==digest)conflict('REQUEST_CONFLICT');return {...parse(prior.response),replayed:true};}
   const result=await work(db,key,digest);
   await db.execute('INSERT INTO management_requests(company_id,request_id,request_hash,response) VALUES (?,?,?,?)',[companyId,key,digest,JSON.stringify(result)]);
   return result;
  };
  try{return transaction?await run(transaction):await withTransaction(pool,run);}catch(error){if(error.code==='ER_DUP_ENTRY')conflict('SALES_DELIVERY_NOTE_DUPLICATE');throw error;}
 }
 async function audit(db,action,before,after){
  const snapshot=note=>({...note,lines:note.lines.map(({id,document_id,...line})=>line)});
  await db.execute('INSERT INTO management_audit_events(company_id,actor,action,entity_type,entity_id,before_data,after_data) VALUES (?,?,?,?,?,?,?)',[companyId,actor,action,'sales_delivery_note',after.id,before?JSON.stringify(snapshot(before)):null,JSON.stringify(snapshot(after))]);
 }
 function unchanged(note,version){if(!Number.isSafeInteger(version)||note.version!==version)conflict('SALES_DELIVERY_NOTE_CHANGED');}
 async function validateLinks(db,data){
  const [[customer]]=await db.execute("SELECT id FROM accounts WHERE company_id=? AND id=? AND kind='subaccount' AND LEFT(code,3) IN ('430','440')",[companyId,data.customer_account_id]);
  if(!customer)fail('SALES_DELIVERY_NOTE_CUSTOMER');
  const items=[...new Set(data.lines.map(line=>line.item_id).filter(Boolean))];
  if(items.length){
   const [rows]=await db.execute('SELECT id FROM purchase_items WHERE company_id=? AND id IN ('+items.map(()=>'?').join(',')+')',[companyId,...items]);
   if(rows.length!==items.length)fail('SALES_DELIVERY_NOTE_ITEM');
  }
 }
 return {
  async list(query={}){
   const params=[companyId];let where='d.company_id=?';
   if(query.status!==undefined){if(!['draft','confirmed','cancelled'].includes(query.status))fail('SALES_DELIVERY_NOTE_FILTER');where+=' AND d.status=?';params.push(query.status);}
   if(query.customer_account_id){where+=' AND d.customer_account_id=?';params.push(id(query.customer_account_id));}
   if(query.from){where+=' AND d.document_date>=?';params.push(date(query.from));}
   if(query.to){where+=' AND d.document_date<=?';params.push(date(query.to));}
   if(query.from&&query.to&&query.from>query.to)fail('SALES_DELIVERY_NOTE_FILTER');
   const [rows]=await pool.execute(`SELECT d.*,a.code AS customer_code,a.description AS customer_name,
    (SELECT COUNT(*) FROM sales_delivery_note_lines l WHERE l.company_id=d.company_id AND l.document_id=d.id) AS line_count,
    (SELECT l.invoice_id FROM sales_delivery_note_invoices l JOIN trade_invoices i ON i.company_id=l.company_id AND i.id=l.invoice_id WHERE l.company_id=d.company_id AND l.note_id=d.id AND i.status<>'void' LIMIT 1) AS active_invoice_id
    FROM sales_delivery_notes d JOIN accounts a ON a.company_id=d.company_id AND a.id=d.customer_account_id
    WHERE ${where} ORDER BY d.document_date DESC,d.id DESC`,params);return rows;
  },
  get:target=>withTransaction(pool,db=>details(db,target)),
  async save(target,body,transaction=null){
   target=target==null?null:id(target);const data=normalizeSalesDeliveryNote(body);
   return operation('save',body,{target,data,version:target?body.version:null},async(db,key,digest)=>{
    let noteId=target;
    const before=noteId?await details(db,noteId,true):null;
    if(before){unchanged(before,body.version);if(before.status!=='draft')conflict('SALES_DELIVERY_NOTE_NOT_DRAFT');if(before.tickets.length)conflict('SALES_TICKET_NOTE_LOCKED');}
    await validateLinks(db,data);
    if(before){
     await db.execute('UPDATE sales_delivery_notes SET customer_account_id=?,reference=?,document_date=?,notes=?,version=version+1 WHERE company_id=? AND id=?',[data.customer_account_id,data.reference,data.document_date,data.notes,companyId,noteId]);
     await db.execute('DELETE FROM sales_delivery_note_lines WHERE company_id=? AND document_id=?',[companyId,noteId]);
    }else{
     const [created]=await db.execute('INSERT INTO sales_delivery_notes(company_id,customer_account_id,reference,document_date,notes,created_by,request_id,request_hash) VALUES (?,?,?,?,?,?,?,?)',[companyId,data.customer_account_id,data.reference,data.document_date,data.notes,actor,key,digest]);noteId=created.insertId;
    }
    for(const line of data.lines)await db.execute('INSERT INTO sales_delivery_note_lines(company_id,document_id,position,item_id,description,quantity,unit_price,discount_rate,tax_rate) VALUES (?,?,?,?,?,?,?,?,?)',[companyId,noteId,line.position,line.item_id,line.description,line.quantity,line.unit_price,line.discount_rate,line.tax_rate]);
    const result=await details(db,noteId);await audit(db,before?'update':'create',before,result);return result;
   },transaction);
  },
  async confirm(target,body){
   target=id(target);if(body?.reviewed!==true)fail('SALES_DELIVERY_NOTE_REVIEW_REQUIRED');
   return operation('confirm',body,{target,version:body.version},async db=>{
    const before=await details(db,target,true);unchanged(before,body.version);
    if(before.status!=='draft')conflict('SALES_DELIVERY_NOTE_NOT_DRAFT');
    if(!before.lines.length)fail('SALES_DELIVERY_NOTE_LINES');
    await validateLinks(db,before);
    await db.execute("UPDATE sales_delivery_notes SET status='confirmed',confirmed_by=?,version=version+1 WHERE company_id=? AND id=?",[actor,companyId,target]);
    const result=await details(db,target);await audit(db,'confirm',before,result);return result;
   });
  },
  async cancel(target,body){
   target=id(target);const reason=text(body?.reason,1000,true);
   return operation('cancel',body,{target,version:body.version,reason},async db=>{
    const before=await details(db,target,true);unchanged(before,body.version);
    if(before.status==='cancelled')conflict('SALES_DELIVERY_NOTE_CANCELLED');
    if(before.invoices.some(invoice=>invoice.status!=='void'))conflict('SALES_INVOICE_ALREADY_LINKED');
    await db.execute("UPDATE sales_delivery_notes SET status='cancelled',cancel_reason=?,version=version+1 WHERE company_id=? AND id=?",[reason,companyId,target]);
    const result=await details(db,target);await audit(db,'cancel',before,result);return result;
   });
  },
 };
}
