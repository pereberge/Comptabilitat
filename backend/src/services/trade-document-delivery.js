import {HttpError} from '../middleware/errors.js';
import {id,fail} from './validation.js';
import {hash} from './invoice-validation.js';
import {createCompanyService} from './companies.js';
import {createSalesDeliveryNoteService} from './sales-delivery-notes.js';
import {createSalesTicketService} from './sales-tickets.js';
import {createPurchaseService} from './purchases.js';
import {renderInvoicePdf} from './invoice-pdf-renderer.js';
import {invoiceFilename,validateEmailDraft,emailDraftMessage} from './invoice-delivery-format.js';
import {purchaseLine,purchaseTotals} from '../../../shared/purchases.js';
export const tradeDocumentTitles={sale_note:'Albarà de venda',purchase_note:'Albarà de compra',ticket:'Tiquet de venda'};
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const number=value=>value==null?'—':String(value).replace('.',',');
const precise=value=>value==null?'—':number(String(value).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,''));
const date=value=>String(value||'').split('-').reverse().join('/');
const fields=(value,keys)=>Object.fromEntries(keys.map(key=>[key,value?.[key]??'']));
function reviewedData(value){const profile=['name','tax_id','address','postal_code','city','province','country','phone','email'];return {document:{...fields(value.document,['id','reference','document_date','status','version','notes','cancel_reason']),lines:value.document.lines.map(line=>fields(line,['description','quantity','unit_price','discount_rate','tax_rate','unit_code']))},company:fields(value.company,profile),party:fields(value.party,profile)};}
export function tradeDocumentHtml(kind,snapshot){
 const {document,company,party}=snapshot,totals=purchaseTotals(document.lines),title=tradeDocumentTitles[kind],states={draft:'Esborrany',confirmed:'Confirmat',cancelled:'Cancel·lat'};
 const identity=profile=>[profile.tax_id?'NIF: '+profile.tax_id:'',profile.address,[profile.postal_code,profile.city,profile.province].filter(Boolean).join(' '),profile.country,profile.phone,profile.email].filter(Boolean).map(value=>'<p>'+escape(value)+'</p>').join('');
 const warning=document.status==='draft'?'ESBORRANY · Pendent de revisió':document.status==='cancelled'?'DOCUMENT CANCEL·LAT':'';
 const rows=document.lines.map(line=>{const value=purchaseLine(line,{unpriced:true});return '<tr><td>'+escape(line.description)+'</td><td class="amount">'+precise(line.quantity)+(line.unit_code?' '+escape(line.unit_code):'')+'</td><td class="amount">'+precise(line.unit_price)+'</td><td class="amount">'+precise(line.discount_rate)+' %</td><td class="amount">'+number(value.base)+'</td><td class="amount">'+precise(line.tax_rate)+' %</td><td class="amount">'+number(value.total)+'</td></tr>';}).join('');
 return '<!doctype html><html lang="ca"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>'+escape(title+' '+document.reference)+'</title><style>@page{size:A4;margin:14mm 12mm 18mm}*{box-sizing:border-box}body{font:11px Arial;color:#21354c;line-height:1.4}header{display:flex;justify-content:space-between;gap:20px;border-bottom:2px solid #21354c;padding-bottom:12px}header>div{min-width:0;overflow-wrap:anywhere}h1{font-size:23px;margin:0}h2{font-size:16px}p{margin:4px 0}.party{margin:18px 0;padding:12px;background:#f4f6fa;break-inside:avoid}.warning{border:1px solid #c69549;padding:12px;font-weight:bold;margin:14px 0}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border-bottom:1px solid #dce4ee;padding:6px 4px;vertical-align:top;overflow-wrap:anywhere}th{background:#edf2f7;text-align:left}th:first-child{width:34%}thead{display:table-header-group}tr{break-inside:avoid}.amount{text-align:right;font-variant-numeric:tabular-nums}.totals{margin:18px 0 18px auto;width:48%;break-inside:avoid}.totals p{display:flex;justify-content:space-between;padding:5px;gap:12px}.grand{border-top:2px solid #21354c;font-size:15px;font-weight:bold}.notes{white-space:pre-wrap;overflow-wrap:anywhere}footer{font-size:9px;margin-top:20px}@media screen{body{max-width:900px;margin:auto;padding:20px}}</style></head><body><header><div><p>'+(kind==='purchase_note'?'Empresa receptora':'Empresa')+'</p><h2>'+escape(company.name)+'</h2>'+identity(company)+'</div><div><h1>'+escape(title)+'</h1><h2>'+escape(document.reference)+'</h2><p>Data: '+escape(date(document.document_date))+'</p><p>Estat: '+escape(states[document.status]||document.status)+'</p></div></header>'+(warning?'<p class="warning">'+escape(warning)+'</p>':'')+'<section class="party"><h2>'+(kind==='purchase_note'?'Proveïdor':'Client')+'</h2><strong>'+escape(party.name)+'</strong>'+identity(party)+'</section><table><thead><tr><th>Article / concepte</th><th class="amount">Quantitat</th><th class="amount">Preu sense IVA</th><th class="amount">Dto.</th><th class="amount">Base</th><th class="amount">IVA</th><th class="amount">Total</th></tr></thead><tbody>'+rows+'</tbody></table><section class="totals">'+(totals.unpriced?'<p class="grand">Pendent de valorar · Hi ha línies sense preu.</p>':'<p><span>Base</span><strong>'+number(totals.base)+' €</strong></p><p><span>IVA</span><strong>'+number(totals.tax_amount)+' €</strong></p><p class="grand"><span>Total</span><strong>'+number(totals.total)+' €</strong></p>')+'</section>'+(document.notes?'<p class="notes">'+escape(document.notes)+'</p>':'')+(document.status==='cancelled'?'<p class="warning">Motiu: '+escape(document.cancel_reason)+'</p>':'')+'<footer>Document de gestió. No acredita el pagament ni substitueix una factura. Imports en euros; preus unitaris sense IVA. Les dades fiscals corresponen a les fitxes actuals.'+(kind==='purchase_note'?' Còpia de gestió de l’albarà de compra: consulta l’original del proveïdor.':'')+'</footer></body></html>';
}
export function createTradeDocumentDeliveryService(pool,companyId,{purchasesRead=false,render=renderInvoicePdf,loadSnapshot}={}){
 function check(kind){if(!Object.hasOwn(tradeDocumentTitles,kind))throw new HttpError(404,'TRADE_DOCUMENT_NOT_FOUND');if(kind==='purchase_note'&&!purchasesRead)throw new HttpError(403,'PERMISSION_DENIED');}
 async function snapshot(kind,target){
  check(kind);target=id(target);let value;
  if(loadSnapshot)value=await loadSnapshot(kind,target);
  else{
   const document=kind==='sale_note'?await createSalesDeliveryNoteService(pool,companyId).get(target):kind==='ticket'?await createSalesTicketService(pool,companyId).get(target):await createPurchaseService(pool,companyId).get('receipts',target);
   const accountId=kind==='purchase_note'?document.supplier_account_id:document.customer_account_id;let party={};
   if(accountId){const [[account]]=await pool.execute('SELECT description,party_profile FROM accounts WHERE company_id=? AND id=?',[companyId,accountId]);if(!account)throw new HttpError(404,'TRADE_DOCUMENT_NOT_FOUND');const profile=typeof account.party_profile==='string'?JSON.parse(account.party_profile):account.party_profile;party={...profile,name:profile?.name||account.description};}
   value={document,party,company:await createCompanyService(pool).getCompany(companyId)};
  }
  return {...value,fingerprint:hash({companyId,kind,...reviewedData(value)})};
 }
 function metadata(kind,value){const {document,party,company,fingerprint}=value;return {kind,id:document.id,title:tradeDocumentTitles[kind],reference:document.reference,document_date:document.document_date,status:document.status,version:document.version,party_name:party.name||'',party_email:party.email||'',company_name:company.name,can_email:document.status==='confirmed',fingerprint};}
 async function attachment(kind,target,options,email=false){
  const value=await snapshot(kind,target);if(value.document.version!==id(options?.version)||value.fingerprint!==options.fingerprint)throw new HttpError(409,'TRADE_DOCUMENT_CHANGED');if(email&&value.document.status!=='confirmed')throw new HttpError(409,'TRADE_DOCUMENT_EMAIL_NOT_READY');
  const file=await render(tradeDocumentHtml(kind,value));if((await snapshot(kind,target)).fingerprint!==value.fingerprint)throw new HttpError(409,'TRADE_DOCUMENT_CHANGED');
  return {file,filename:invoiceFilename({reference:value.document.reference||String(value.document.id),issuer_snapshot:value.company},'pdf').replace(/^factura-/,({sale_note:'albara-venda-',purchase_note:'albara-compra-',ticket:'tiquet-'})[kind])};
 }
 return {async get(kind,target){return metadata(kind,await snapshot(kind,target));},pdf:(kind,target,options)=>attachment(kind,target,options),async draft(kind,target,body){
  if(!body||typeof body!=='object'||Array.isArray(body))fail('INVOICE_EMAIL_INVALID');const {version,fingerprint,...fields}=body,data=validateEmailDraft(fields);if(data.source==='original'||data.document_id)fail('INVOICE_EMAIL_INVALID');const result=await attachment(kind,target,{version,fingerprint},true);return {file:emailDraftMessage(data,result.file,result.filename),filename:result.filename.replace(/\.pdf$/,'.eml')};
 }};
}
