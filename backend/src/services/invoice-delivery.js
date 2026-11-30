import {createInvoiceService} from './invoices.js';
import {HttpError} from '../middleware/errors.js';
import {invoiceFilename,invoiceHtml,validateEmailDraft,validateDeliveryOptions} from './invoice-delivery-format.js';
import {renderInvoicePdf} from './invoice-pdf-renderer.js';
import {createInvoiceEmailHistory,invoiceEmailRequest} from './invoice-email-history.js';
export function createInvoiceDeliveryService(pool,companyId,{render=renderInvoicePdf,actor='local'}={}){
 const history=createInvoiceEmailHistory(pool,companyId,actor);
 async function load(invoiceId){return createInvoiceService(pool,companyId).get(invoiceId);}
 async function html(invoice){
  let logo='';if(invoice.direction==='issued'){const [[row]]=await pool.execute('SELECT mime_type,content FROM company_logos WHERE company_id=?',[companyId]);if(row)logo='data:'+row.mime_type+';base64,'+row.content.toString('base64');}
  return invoiceHtml(invoice,logo);
 }
 async function pdf(invoice,options){
  const selected=validateDeliveryOptions(options),documentId=selected.document_id||(selected.source!=='generated'&&(selected.source==='original'||invoice.direction==='received')?invoice.documents[0]?.id:null);
  if(documentId){
   const [[original]]=await pool.execute('SELECT source_pdf,source_name FROM invoice_documents WHERE company_id=? AND invoice_id=? AND id=?',[companyId,invoice.id,documentId]);
   if(!original)throw new HttpError(404,'INVOICE_PDF_SOURCE_NOT_FOUND');return {invoice,file:original.source_pdf,filename:invoiceFilename(invoice),original:true};
  }
  if(selected.source==='original')throw new HttpError(404,'INVOICE_PDF_SOURCE_NOT_FOUND');
  return {invoice,file:await render(await html(invoice)),filename:invoiceFilename(invoice),original:false};
 }
 return {
  print:async invoiceId=>html(await load(invoiceId)),
  pdf:async(invoiceId,options={})=>pdf(await load(invoiceId),options),
  history:invoiceId=>history.list(invoiceId),
  async draft(invoiceId,body){if(!body||typeof body!=='object'||Array.isArray(body))throw new HttpError(400,'INVOICE_EMAIL_INVALID');const request=invoiceEmailRequest(invoiceId,body),data=validateEmailDraft(request.fields);return history.prepare(invoiceId,request,async()=>({...await pdf(await load(invoiceId),{source:data.source,document_id:data.document_id}),data}));},
 };
}
