import {randomUUID} from 'node:crypto';
import {HttpError} from '../middleware/errors.js';
import {withTransaction} from '../db/transaction.js';
import {lockCompany} from './subaccounts.js';
import {id,date,fail} from './validation.js';
import {hash,requestId,text} from './invoice-validation.js';
import {purchaseLine,purchaseTotals} from '../../../shared/purchases.js';
import {normalizeSalesDeliveryNote,createSalesDeliveryNoteService} from './sales-delivery-notes.js';

const conflict=code=>{throw new HttpError(409,code);};
const parse=value=>typeof value==='string'?JSON.parse(value):value;
export function normalizeSalesTicket(body){
 const data=normalizeSalesDeliveryNote(body);
 try{for(const line of data.lines)purchaseLine(line);}catch{fail('SALES_TICKET_PRICE_REQUIRED');}
 return data;
}
export function salesTicketSelection(body){
 if(!Array.isArray(body?.tickets)||!body.tickets.length||body.tickets.length>100)fail('SALES_TICKET_SELECTION');
 const tickets=body.tickets.map(row=>{
  if(!row||!Number.isSafeInteger(row.version)||row.version<1)fail('SALES_TICKET_SELECTION');
  return {id:id(row.id),version:row.version};
 }).sort((a,b)=>a.id-b.id);
 if(new Set(tickets.map(row=>row.id)).size!==tickets.length)fail('SALES_TICKET_SELECTION');
 return {tickets,reference:text(body.reference,100,true),document_date:date(body.document_date)};
}
export function createSalesTicketService(pool,companyId,actor='local'){
 async function details(db,target){
  const [[ticket]]=await db.execute('SELECT t.*,a.code AS customer_code,a.description AS customer_name FROM sales_tickets t JOIN accounts a ON a.company_id=t.company_id AND a.id=t.customer_account_id WHERE t.company_id=? AND t.id=?',[companyId,id(target)]);
  if(!ticket)throw new HttpError(404,'SALES_TICKET_NOT_FOUND');
  const [lines]=await db.execute('SELECT * FROM sales_ticket_lines WHERE company_id=? AND document_id=? ORDER BY position',[companyId,ticket.id]);
  const [[delivery]]=await db.execute('SELECT n.id,n.reference,n.document_date,n.status FROM sales_ticket_delivery_notes l JOIN sales_delivery_notes n ON n.company_id=l.company_id AND n.id=l.note_id WHERE l.company_id=? AND l.ticket_id=?',[companyId,ticket.id]);
  return {...ticket,lines,delivery_note:delivery||null,totals:purchaseTotals(lines)};
 }
 async function audit(db,action,before,after){
  await db.execute('INSERT INTO management_audit_events(company_id,actor,action,entity_type,entity_id,before_data,after_data) VALUES (?,?,?,?,?,?,?)',[companyId,actor,action,'sales_ticket',after.id,before?JSON.stringify(before):null,JSON.stringify(after)]);
 }
 async function operation(action,body,payload,work){
  const key=requestId(body?.request_id),digest=hash({action:'sales-ticket:'+action,payload});
  try{return await withTransaction(pool,async db=>{
   await lockCompany(db,companyId);
   const [[prior]]=await db.execute('SELECT request_hash,response FROM management_requests WHERE company_id=? AND request_id=?',[companyId,key]);
   if(prior){if(prior.request_hash!==digest)conflict('REQUEST_CONFLICT');return {...parse(prior.response),replayed:true};}
   const result=await work(db,key,digest);
   await db.execute('INSERT INTO management_requests(company_id,request_id,request_hash,response) VALUES (?,?,?,?)',[companyId,key,digest,JSON.stringify(result)]);return result;
  });}catch(error){if(error.code==='ER_DUP_ENTRY')conflict('SALES_TICKET_DUPLICATE');throw error;}
 }
 function unchanged(ticket,version){if(!Number.isSafeInteger(version)||ticket.version!==version)conflict('SALES_TICKET_CHANGED');}
 async function validate(db,data){
  const [[customer]]=await db.execute("SELECT id FROM accounts WHERE company_id=? AND id=? AND kind='subaccount' AND LEFT(code,3) IN ('430','440')",[companyId,data.customer_account_id]);
  if(!customer)fail('SALES_DELIVERY_NOTE_CUSTOMER');
  const ids=[...new Set(data.lines.map(line=>line.item_id).filter(Boolean))];
  if(ids.length){const [items]=await db.execute('SELECT id FROM purchase_items WHERE company_id=? AND id IN ('+ids.map(()=>'?').join(',')+')',[companyId,...ids]);if(items.length!==ids.length)fail('SALES_DELIVERY_NOTE_ITEM');}
 }
 return {
  async list(query={}){
   const params=[companyId];let where='t.company_id=?';
   if(query.status!==undefined){if(!['draft','confirmed','cancelled'].includes(query.status))fail('SALES_TICKET_FILTER');where+=' AND t.status=?';params.push(query.status);}
   if(query.customer_account_id){where+=' AND t.customer_account_id=?';params.push(id(query.customer_account_id));}
   if(query.from){where+=' AND t.document_date>=?';params.push(date(query.from));}
   if(query.to){where+=' AND t.document_date<=?';params.push(date(query.to));}
   if(query.from&&query.to&&query.from>query.to)fail('SALES_TICKET_FILTER');
   const [rows]=await pool.execute(`SELECT t.*,a.code AS customer_code,a.description AS customer_name,l.note_id,n.reference AS note_reference,n.status AS note_status,(SELECT COUNT(*) FROM sales_ticket_lines x WHERE x.company_id=t.company_id AND x.document_id=t.id) AS line_count FROM sales_tickets t JOIN accounts a ON a.company_id=t.company_id AND a.id=t.customer_account_id LEFT JOIN sales_ticket_delivery_notes l ON l.company_id=t.company_id AND l.ticket_id=t.id LEFT JOIN sales_delivery_notes n ON n.company_id=l.company_id AND n.id=l.note_id WHERE ${where} ORDER BY t.document_date DESC,t.id DESC`,params);return rows;
  },
  get:target=>withTransaction(pool,db=>details(db,target)),
  async save(target,body){
   target=target==null?null:id(target);const data=normalizeSalesTicket(body);
   return operation('save',body,{target,data,version:target?body.version:null},async(db,key,digest)=>{
    const before=target?await details(db,target):null;let ticketId=target;
    if(before){unchanged(before,body.version);if(before.status!=='draft')conflict('SALES_TICKET_NOT_DRAFT');}
    await validate(db,data);
    if(before){await db.execute('UPDATE sales_tickets SET customer_account_id=?,reference=?,document_date=?,notes=?,version=version+1 WHERE company_id=? AND id=?',[data.customer_account_id,data.reference,data.document_date,data.notes,companyId,target]);await db.execute('DELETE FROM sales_ticket_lines WHERE company_id=? AND document_id=?',[companyId,target]);}
    else{const [row]=await db.execute('INSERT INTO sales_tickets(company_id,customer_account_id,reference,document_date,notes,created_by,request_id,request_hash) VALUES (?,?,?,?,?,?,?,?)',[companyId,data.customer_account_id,data.reference,data.document_date,data.notes,actor,key,digest]);ticketId=row.insertId;}
    for(const line of data.lines)await db.execute('INSERT INTO sales_ticket_lines(company_id,document_id,position,item_id,description,quantity,unit_price,discount_rate,tax_rate) VALUES (?,?,?,?,?,?,?,?,?)',[companyId,ticketId,line.position,line.item_id,line.description,line.quantity,line.unit_price,line.discount_rate,line.tax_rate]);
    const result=await details(db,ticketId);await audit(db,before?'update':'create',before,result);return result;
   });
  },
  async confirm(target,body){
   target=id(target);if(body?.reviewed!==true)fail('SALES_TICKET_REVIEW_REQUIRED');
   return operation('confirm',body,{target,version:body.version},async db=>{
    const before=await details(db,target);unchanged(before,body.version);if(before.status!=='draft')conflict('SALES_TICKET_NOT_DRAFT');
    normalizeSalesTicket(before);await validate(db,before);
    await db.execute("UPDATE sales_tickets SET status='confirmed',confirmed_by=?,version=version+1 WHERE company_id=? AND id=?",[actor,companyId,target]);
    const result=await details(db,target);await audit(db,'confirm',before,result);return result;
   });
  },
  async cancel(target,body){
   target=id(target);const reason=text(body?.reason,1000,true);
   return operation('cancel',body,{target,version:body.version,reason},async db=>{
    const before=await details(db,target);unchanged(before,body.version);if(before.status==='cancelled')conflict('SALES_TICKET_CANCELLED');if(before.delivery_note)conflict('SALES_TICKET_LINKED');
    await db.execute("UPDATE sales_tickets SET status='cancelled',cancel_reason=?,version=version+1 WHERE company_id=? AND id=?",[reason,companyId,target]);
    const result=await details(db,target);await audit(db,'cancel',before,result);return result;
   });
  },
  async convert(body){
   const data=salesTicketSelection(body);if(body.reviewed!==true)fail('SALES_TICKET_REVIEW_REQUIRED');
   return operation('convert',body,data,async db=>{
    const tickets=[];
    for(const selection of data.tickets){const ticket=await details(db,selection.id);unchanged(ticket,selection.version);if(ticket.status!=='confirmed')conflict('SALES_TICKET_NOT_CONFIRMED');if(ticket.delivery_note)conflict('SALES_TICKET_LINKED');tickets.push(ticket);}
    const customer=tickets[0].customer_account_id;
    if(tickets.some(ticket=>ticket.customer_account_id!==customer))fail('SALES_TICKET_CUSTOMER');
    if(tickets.some(ticket=>ticket.document_date>data.document_date))fail('SALES_TICKET_DATE');
    const draft={customer_account_id:customer,reference:data.reference,document_date:data.document_date,lines:tickets.flatMap(ticket=>ticket.lines),request_id:randomUUID()};
    const note=await createSalesDeliveryNoteService(pool,companyId,actor).save(null,draft,db);
    for(const [index,ticket] of tickets.entries()){
     await db.execute('INSERT INTO sales_ticket_delivery_notes(company_id,ticket_id,note_id,position,source_version,source_hash) VALUES (?,?,?,?,?,?)',[companyId,ticket.id,note.id,index+1,ticket.version,hash(normalizeSalesTicket(ticket))]);
     await db.execute('UPDATE sales_tickets SET version=version+1 WHERE company_id=? AND id=?',[companyId,ticket.id]);
     await audit(db,'delivery',ticket,await details(db,ticket.id));
    }
    return {note_id:note.id,reference:note.reference,ticket_ids:tickets.map(ticket=>ticket.id),totals:note.totals};
   });
  },
 };
}
