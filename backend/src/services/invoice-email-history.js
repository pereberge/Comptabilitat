import {randomUUID,createHash} from 'node:crypto';
import {withTransaction} from '../db/transaction.js';
import {lockCompany} from './subaccounts.js';
import {id,fail} from './validation.js';
import {hash,requestId} from './invoice-validation.js';
import {HttpError} from '../middleware/errors.js';
import {emailDraftMessage} from './invoice-delivery-format.js';
const changed=()=>{throw new HttpError(409,'INVOICE_EMAIL_ALREADY_SENT');};
export function invoiceEmailRequest(invoiceId,body){
 const {request_id,confirm_resend=false,expected_send_count=0,...fields}=body||{};
 if(!Number.isSafeInteger(expected_send_count)||expected_send_count<0||typeof confirm_resend!=='boolean')fail('INVOICE_EMAIL_INVALID');
 const key=request_id===undefined?randomUUID():requestId(request_id);return {key,fields,expected:expected_send_count,confirmed:confirm_resend,digest:hash({invoiceId:id(invoiceId),fields,expected_send_count,confirm_resend})};
}
export function invoiceCopyMail(data,invoice,copy){
 if(!copy)return data;const prefix='Còpia de l’enviament · ',message='Còpia de l’enviament de la factura '+invoice.reference+'.\n\n';return {...data,subject:prefix+data.subject.slice(0,200-prefix.length),message:message+data.message.slice(0,6000-message.length)};
}
export function createInvoiceEmailHistory(pool,companyId,actor='local'){
 async function count(db,invoiceId){const [[row]]=await db.execute('SELECT COUNT(*) AS count FROM invoice_email_deliveries WHERE company_id=? AND invoice_id=?',[companyId,invoiceId]);return row.count;}
 async function replay(db,request){const [[row]]=await db.execute('SELECT request_hash,eml_content,eml_filename,send_number,id FROM invoice_email_deliveries WHERE company_id=? AND request_id=?',[companyId,request.key]);if(!row)return null;if(row.request_hash!==request.digest)throw new HttpError(409,'REQUEST_CONFLICT');return {file:row.eml_content,filename:row.eml_filename,send_count:row.send_number,delivery_id:row.id};}
 function check(number,request){if(number!==request.expected||number>0&&!request.confirmed)changed();}
 return {
  async list(invoiceId){invoiceId=id(invoiceId);const [[invoice]]=await pool.execute('SELECT id FROM trade_invoices WHERE company_id=? AND id=?',[companyId,invoiceId]);if(!invoice)throw new HttpError(404,'INVOICE_NOT_FOUND');const [rows]=await pool.execute('SELECT id,send_number,is_copy,recipient,subject,message,eml_filename,source,sent_at,actor FROM invoice_email_deliveries WHERE company_id=? AND invoice_id=? ORDER BY send_number DESC',[companyId,invoiceId]);return rows;},
  async prepare(invoiceId,request,makeAttachment){
   invoiceId=id(invoiceId);const prior=await replay(pool,request);if(prior)return prior;const number=await count(pool,invoiceId);check(number,request);const attachment=await makeAttachment(number>0),copy=number>0,details=invoiceCopyMail(attachment.data,attachment.invoice,copy),pdfName=(copy?'copia-enviament-':'')+attachment.filename,filename=pdfName.replace(/\.pdf$/,'.eml'),file=emailDraftMessage(details,attachment.file,pdfName);
   if(file.length>16*1024*1024)fail('INVOICE_PDF_TOO_LARGE');
   return withTransaction(pool,async db=>{await lockCompany(db,companyId);const saved=await replay(db,request);if(saved)return saved;const [[invoice]]=await db.execute('SELECT id FROM trade_invoices WHERE company_id=? AND id=?',[companyId,invoiceId]);if(!invoice)throw new HttpError(404,'INVOICE_NOT_FOUND');const latest=await count(db,invoiceId);check(latest,request);const [row]=await db.execute('INSERT INTO invoice_email_deliveries(company_id,invoice_id,send_number,is_copy,recipient,subject,message,source,sent_at,actor,request_id,request_hash,eml_filename,eml_sha256,eml_content) VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP(6),?,?,?,?,?,?)',[companyId,invoiceId,latest+1,copy?1:0,details.to,details.subject,details.message,attachment.original?'original':'generated',actor,request.key,request.digest,filename,createHash('sha256').update(file).digest('hex'),file]);return {file,filename,send_count:latest+1,delivery_id:row.insertId};});
  },
 };
}
