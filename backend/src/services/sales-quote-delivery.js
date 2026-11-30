import {HttpError} from '../middleware/errors.js';
import {id,fail} from './validation.js';
import {createSalesQuoteService,quoteToday} from './sales-quotes.js';
import {createCompanyService} from './companies.js';
import {invoiceFilename,validateEmailDraft,emailDraftMessage} from './invoice-delivery-format.js';
import {renderInvoicePdf} from './invoice-pdf-renderer.js';
import {purchaseLine,purchaseTotals} from '../../../shared/purchases.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const amount=value=>String(value).replace('.',',');
const precise=value=>amount(String(value).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,''));
const day=value=>String(value||'').split('-').reverse().join('/');
const states={draft:'Esborrany',confirmed:'Confirmat',accepted:'Acceptat',cancelled:'Cancel·lat'};
export const quoteFilename=(quote,extension='pdf')=>invoiceFilename(quote,extension).replace(/^factura-/,'pressupost-');
export function salesQuoteHtml(quote,logo=''){
 const issuer=quote.issuer_snapshot||{},customer=quote.customer_snapshot||quote.customer_profile||{},totals=purchaseTotals(quote.lines);
 const identity=person=>[person.tax_id?'NIF: '+person.tax_id:'',person.address,[person.postal_code,person.city,person.province].filter(Boolean).join(' '),person.country,person.phone,person.email].filter(Boolean).map(value=>'<p>'+escape(value)+'</p>').join('');
 const safeLogo=/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(logo)?'<img class="logo" alt="Anagrama" src="'+logo+'">':'';
 const rows=quote.lines.map(line=>{const totals=purchaseLine(line);return '<tr><td>'+escape(line.item_code||'')+'<br>'+escape(line.description)+'</td><td class="number">'+precise(line.quantity)+'</td><td class="number">'+precise(line.unit_price)+'</td><td class="number">'+precise(line.discount_rate)+' %</td><td class="number">'+amount(totals.base)+'</td><td class="number">'+precise(line.tax_rate)+' %</td><td class="number">'+amount(totals.total)+'</td></tr>';}).join('');
 const warning=quote.status==='draft'?'ESBORRANY · Pendent de revisió':quote.status==='cancelled'?'PRESSUPOST CANCEL·LAT':quote.expired?'PRESSUPOST CADUCAT':'';
 return '<!DOCTYPE html><html lang="ca"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>Pressupost '+escape(quote.reference)+'</title><style>'+`
 @page{size:A4;margin:14mm 12mm 18mm}*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#21354c;line-height:1.5;margin:0}header{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #21354c;padding-bottom:16px}h1{font-size:26px;margin:0}h2{font-size:16px;margin:0 0 8px}p{margin:3px 0}.reference{text-align:right}.logo{max-width:55mm;max-height:25mm;object-fit:contain}.client{padding:14px;background:#f4f6fa;margin:18px 0;break-inside:avoid}.warning{padding:12px;border:1px solid #c69549;margin:14px 0;font-weight:bold}table{width:100%;border-collapse:collapse;table-layout:fixed}thead{display:table-header-group}th,td{border-bottom:1px solid #dce3ec;padding:8px 5px;vertical-align:top;overflow-wrap:anywhere}th{background:#edf2f7;text-align:left}th:first-child{width:32%}.number{text-align:right;font-variant-numeric:tabular-nums}tr{break-inside:avoid}.totals{margin:18px 0 18px auto;width:48%;break-inside:avoid}.totals p{display:flex;justify-content:space-between;gap:12px;padding:5px}.grand{font-weight:bold;border-top:2px solid #21354c;font-size:15px}.notes{white-space:pre-wrap;overflow-wrap:anywhere}footer{font-size:10px;margin-top:18px}header>div{min-width:0;overflow-wrap:anywhere}@media screen{body{max-width:900px;padding:20px;margin:auto}}
 `+'</style></head><body><header><div>'+safeLogo+'<h2>'+escape(issuer.name)+'</h2>'+identity(issuer)+'</div><div class="reference"><h1>Pressupost</h1><h2>'+escape(quote.reference)+'</h2><p>Data: '+escape(day(quote.document_date))+'</p><p><strong>Vàlid fins al '+escape(day(quote.valid_until))+'</strong></p><p>Estat: '+escape(states[quote.status]||quote.status)+'</p>'+(quote.accepted_on?'<p>Acceptat el '+escape(day(quote.accepted_on))+'</p>':'')+'</div></header>'+(warning?'<p class="warning">'+escape(warning)+'</p>':'')+'<section class="client"><h2>Client</h2><strong>'+escape(customer.name||quote.customer_name)+'</strong>'+identity(customer)+'</section><table><thead><tr><th>Article / concepte</th><th class="number">Quantitat</th><th class="number">Preu sense IVA</th><th class="number">Dto.</th><th class="number">Base</th><th class="number">IVA</th><th class="number">Total</th></tr></thead><tbody>'+rows+'</tbody></table><section class="totals"><p><span>Base</span><strong>'+amount(totals.base)+' €</strong></p><p><span>IVA</span><strong>'+amount(totals.tax_amount)+' €</strong></p><p class="grand"><span>Total</span><strong>'+amount(totals.total)+' €</strong></p></section>'+(quote.notes?'<p class="notes">'+escape(quote.notes)+'</p>':'')+(quote.status==='cancelled'?'<p class="warning">Motiu: '+escape(quote.cancel_reason)+'</p>':'')+'<footer>Imports en euros. Els preus unitaris s’indiquen sense IVA.</footer></body></html>';
}
export function createSalesQuoteDeliveryService(pool,companyId,{render=renderInvoicePdf,today=quoteToday}={}){
 const service=createSalesQuoteService(pool,companyId,'local',{today});
 async function load(target,version,email=false){
  const quote=await service.get(target);if(quote.version!==id(version))throw new HttpError(409,'QUOTE_CHANGED');
  if(email&&(!['confirmed','accepted'].includes(quote.status)||quote.expired||quote.document_date>today()))throw new HttpError(409,'QUOTE_EMAIL_NOT_READY');
  return quote;
 }
 async function html(quote){
  let logo='';const [[row]]=await pool.execute('SELECT mime_type,content FROM company_logos WHERE company_id=?',[companyId]);if(row)logo='data:'+row.mime_type+';base64,'+row.content.toString('base64');
  const issuer=quote.issuer_snapshot||await createCompanyService(pool).getCompany(companyId);
  return salesQuoteHtml({...quote,issuer_snapshot:issuer},logo);
 }
 async function attachment(target,version,email=false){const quote=await load(target,version,email),file=await render(await html(quote));await load(target,version,email);return {file,filename:quoteFilename(quote)};}
 return {
  async print(target,version){const content=await html(await load(target,version));await load(target,version);return content;},
  pdf:(target,version)=>attachment(target,version),
  async draft(target,body){
   if(!body||typeof body!=='object'||Array.isArray(body))fail('INVOICE_EMAIL_INVALID');
   const {version,...fields}=body,data=validateEmailDraft(fields);if(data.document_id||data.source==='original')fail('INVOICE_EMAIL_INVALID');
   const result=await attachment(target,version,true);return {file:emailDraftMessage(data,result.file,result.filename),filename:result.filename.replace(/\.pdf$/,'.eml')};
  },
 };
}
