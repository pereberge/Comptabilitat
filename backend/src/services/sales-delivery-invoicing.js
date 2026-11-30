import {randomUUID} from 'node:crypto';
import {HttpError} from '../middleware/errors.js';
import {withTransaction} from '../db/transaction.js';
import {lockCompany} from './subaccounts.js';
import {id,date,fail} from './validation.js';
import {hash,requestId,validateInvoice} from './invoice-validation.js';
import {createInvoiceService} from './invoices.js';
import {purchaseLine,purchaseNumber,purchaseDecimal} from '../../../shared/purchases.js';
import {calculateInvoice} from '../../../shared/invoice-money.js';
import {emptyPartyProfile} from '../../../shared/account-party.js';
import {partyPaymentReceipts} from '../../../shared/party-payments.js';

const parse=value=>typeof value==='string'?JSON.parse(value):value;
const conflict=code=>{throw new HttpError(409,code);};
export function salesInvoiceSelection(body){
 if(!Array.isArray(body?.notes)||!body.notes.length||body.notes.length>40)fail('SALES_INVOICE_SELECTION');
 const notes=body.notes.map(note=>{if(!Number.isSafeInteger(note?.version)||note.version<1)fail('SALES_INVOICE_SELECTION');return {id:id(note.id),version:note.version};}).sort((a,b)=>a.id-b.id);
 if(new Set(notes.map(note=>note.id)).size!==notes.length)fail('SALES_INVOICE_SELECTION');
 if(body.prices!==undefined&&!Array.isArray(body.prices))fail('SALES_INVOICE_PRICES');
 const prices=(body.prices||[]).map(price=>{let value;try{value=purchaseDecimal(purchaseNumber(price.unit_price));}catch{fail('SALES_INVOICE_PRICES');}return {line_id:id(price.line_id),unit_price:value};}).sort((a,b)=>a.line_id-b.line_id);
 if(new Set(prices.map(price=>price.line_id)).size!==prices.length||prices.length>40)fail('SALES_INVOICE_PRICES');
 return {exercise_id:id(body.exercise_id),notes,prices};
}
export function createSalesDeliveryInvoicingService(pool,companyId,actor='local'){
 async function prepare(db,selection,invoiceDate){
  const [[exercise]]=await db.execute('SELECT id,start_date,end_date,status FROM accounting_exercises WHERE company_id=? AND id=? FOR UPDATE',[companyId,selection.exercise_id]);
  if(!exercise)throw new HttpError(404,'EXERCISE_NOT_FOUND');if(exercise.status!=='open')fail('EXERCISE_CLOSED');
  const notes=[],lines=[],prices=new Map(selection.prices.map(price=>[price.line_id,price.unit_price])),usedPrices=new Set();let customerId=null,latest='';
  for(const selected of selection.notes){
   const [[note]]=await db.execute('SELECT * FROM sales_delivery_notes WHERE company_id=? AND id=? FOR UPDATE',[companyId,selected.id]);
   if(!note)throw new HttpError(404,'SALES_DELIVERY_NOTE_NOT_FOUND');
   if(note.version!==selected.version)conflict('SALES_DELIVERY_NOTE_CHANGED');
   if(note.status!=='confirmed')conflict('SALES_INVOICE_NOT_CONFIRMED');
   if(customerId!==null&&customerId!==note.customer_account_id)fail('SALES_INVOICE_CUSTOMER');customerId=note.customer_account_id;
   const [[active]]=await db.execute("SELECT l.id FROM sales_delivery_note_invoices l JOIN trade_invoices i ON i.company_id=l.company_id AND i.id=l.invoice_id WHERE l.company_id=? AND l.note_id=? AND i.status<>'void' LIMIT 1",[companyId,note.id]);
   if(active)conflict('SALES_INVOICE_ALREADY_LINKED');
   const [source]=await db.execute('SELECT * FROM sales_delivery_note_lines WHERE company_id=? AND document_id=? ORDER BY position,id',[companyId,note.id]);
   if(!source.length)fail('SALES_DELIVERY_NOTE_LINES');
   const resolved=source.map(line=>{
    if(prices.has(line.id)){if(line.unit_price!==null)fail('SALES_INVOICE_PRICES');usedPrices.add(line.id);}
    const priced={...line,unit_price:prices.get(line.id)??line.unit_price};
    if(priced.unit_price===null)fail('SALES_INVOICE_UNPRICED');
    let amounts;try{amounts=purchaseLine(priced);}catch{fail('SALES_INVOICE_PRICES');}
    const invoice_description=('Albarà '+note.reference+' · '+line.description).slice(0,200);
    lines.push({description:invoice_description,base:amounts.base,tax_rate:amounts.tax_rate});
    return {description:line.description,invoice_description,...amounts};
   });
   notes.push({...note,source_lines:source,invoice_lines:resolved});if(note.document_date>latest)latest=note.document_date;
  }
  if(usedPrices.size!==prices.size)fail('SALES_INVOICE_PRICES');if(lines.length>40)fail('SALES_INVOICE_TOO_MANY_LINES');
  const [[customer]]=await db.execute("SELECT id,code,description,party_profile,payment_profile FROM accounts WHERE company_id=? AND id=? AND kind='subaccount' AND LEFT(code,3) IN ('430','440')",[companyId,customerId]);
  if(!customer)fail('SALES_DELIVERY_NOTE_CUSTOMER');
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
  const initial=today<exercise.start_date?exercise.start_date:today>exercise.end_date?exercise.end_date:today;
  invoiceDate=date(invoiceDate|| (latest>initial?latest:initial));
  if(invoiceDate<latest)fail('SALES_INVOICE_DATE');if(invoiceDate<exercise.start_date||invoiceDate>exercise.end_date)fail('DATE_OUTSIDE_EXERCISE');
  let totals;try{totals=calculateInvoice(lines);}catch(error){fail(error.message);}
  const profile=parse(customer.party_profile)||{},payment=parse(customer.payment_profile)||{};
  const proposal_hash=hash({company_id:companyId,exercise_id:exercise.id,notes,customer,prices:selection.prices});
  const form={exercise_id:exercise.id,direction:'issued',reference:'',invoice_date:invoiceDate,posting_date:invoiceDate,
   party:{...emptyPartyProfile(),name:customer.description,...profile},party_account_id:customer.id,party_parent:customer.code.startsWith('440')?'4400':'4300',
   offset_account_id:'',vat_account_id:'',withholding_account_id:'',withholding_rate:'0',payment_method:payment.payment_method||'transfer',
   notes:('Albarans: '+notes.map(note=>note.reference).join(', ')).slice(0,1000),lines:totals.lines,
   automatic_receipts:true,receipts:partyPaymentReceipts(totals.total_amount,invoiceDate,payment),request_id:randomUUID()};
  return {selection,proposal_hash,notes,totals,form};
 }
 return {
  preview:body=>withTransaction(pool,async db=>{await lockCompany(db,companyId);const result=await prepare(db,salesInvoiceSelection(body),body.invoice_date);return {...result,notes:result.notes.map(({source_lines,...note})=>note)};}),
  async post(body){
   const selection=salesInvoiceSelection(body),key=requestId(body.request_id);
   if(typeof body.proposal_hash!=='string'||!/^[a-f0-9]{64}$/.test(body.proposal_hash)||body.reviewed!==true)fail('SALES_INVOICE_REVIEW_REQUIRED');
   if(body.form?.auto_reference!==undefined&&typeof body.form.auto_reference!=='boolean')fail('INVALID_INVOICE_NUMBERING');
   const automatic=body.form?.auto_reference===true,form=validateInvoice({...body.form,request_id:key,...(automatic?{reference:'__AUTO__'}:{})});
   const digest=hash({action:'sales-delivery-invoice',selection,proposal_hash:body.proposal_hash,form,automatic});
   return withTransaction(pool,async db=>{
    await lockCompany(db,companyId);
    const [[prior]]=await db.execute('SELECT request_hash,response FROM management_requests WHERE company_id=? AND request_id=?',[companyId,key]);
    if(prior){if(prior.request_hash!==digest)conflict('REQUEST_CONFLICT');return {...parse(prior.response),replayed:true};}
    const prepared=await prepare(db,selection,form.invoice_date);
    if(prepared.proposal_hash!==body.proposal_hash)conflict('SALES_INVOICE_CHANGED');
    if(form.direction!=='issued'||form.exercise_id!==selection.exercise_id||form.party_account_id!==prepared.form.party_account_id)fail('SALES_INVOICE_CONTEXT');
    const canonical=rows=>JSON.stringify(rows.map(row=>({description:row.description,base:row.base,tax_rate:row.tax_rate})));
    if(canonical(form.lines)!==canonical(prepared.form.lines))fail('SALES_INVOICE_AMOUNTS_CHANGED');
    const invoice=await createInvoiceService(pool,companyId).create({...form,...(automatic?{auto_reference:true}:{})},{db});
    if(invoice.replayed)conflict('REQUEST_CONFLICT');
    for(const note of prepared.notes){
     await db.execute('INSERT INTO sales_delivery_note_invoices(company_id,note_id,invoice_id,source_version,source_hash,invoice_lines,created_by) VALUES (?,?,?,?,?,?,?)',[companyId,note.id,invoice.id,note.version,prepared.proposal_hash,JSON.stringify(note.invoice_lines),actor]);
     await db.execute('UPDATE sales_delivery_notes SET version=version+1 WHERE company_id=? AND id=?',[companyId,note.id]);
     await db.execute('INSERT INTO management_audit_events(company_id,actor,action,entity_type,entity_id,before_data,after_data) VALUES (?,?,?,?,?,?,?)',[companyId,actor,'invoice','sales_delivery_note',note.id,JSON.stringify({id:note.id,version:note.version}),JSON.stringify({id:note.id,version:note.version+1,invoice_id:invoice.id})]);
    }
    const response={id:invoice.id,invoice_id:invoice.id,entry_id:invoice.entry_id,reference:invoice.reference,note_ids:prepared.notes.map(note=>note.id),replayed:false};
    await db.execute('INSERT INTO management_requests(company_id,request_id,request_hash,response) VALUES (?,?,?,?)',[companyId,key,digest,JSON.stringify(response)]);
    return response;
   });
  },
 };
}
