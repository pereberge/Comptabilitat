import {documentListTitles,documentListCells,listColumns,documentStates} from '../../../shared/document-lists.js';
import {id,date,fail} from './validation.js';
import {HttpError} from '../middleware/errors.js';
import {hash} from './invoice-validation.js';
import {renderInvoicePdf} from './invoice-pdf-renderer.js';
import {validateEmailDraft,emailDraftMessage} from './invoice-delivery-format.js';
import {createCompanyService} from './companies.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export function listFilters(kind,query={}){
 if(!Object.hasOwn(documentListTitles,kind)||!query||typeof query!=='object')fail('DOCUMENT_LIST_FILTER');
 const result={from:query.from?date(query.from):'',to:query.to?date(query.to):'',search:query.search??'',direction:query.direction||'all',status:query.status||'all',undated:query.undated===true||query.undated==='true',delivery:query.delivery||'all'};
 if(!['all','sent','unsent'].includes(result.delivery)||kind!=='factures'&&result.delivery!=='all')fail('DOCUMENT_LIST_FILTER');
 if(result.from&&result.to&&result.from>result.to||typeof result.search!=='string'||result.search.length>200||/[\u0000-\u001f]/.test(result.search)||!['all','issued','received'].includes(result.direction)||!['all','draft','confirmed','cancelled','posted','void'].includes(result.status))fail('DOCUMENT_LIST_FILTER');result.search=result.search.trim();return result;
}
export function documentListHtml(report,company){
 const deliveryLabel=report.title===documentListTitles.factures?'<p>Enviament: '+escape(({all:'Tots',sent:'Només factures enviades',unsent:'Pendents d’enviar'})[report.filters.delivery||'all'])+'</p>':'';
 const rows=report.rows.map(row=>'<tr>'+documentListCells(row).map((value,index)=>'<td>'+escape(index===2&&value?value.split('-').reverse().join('/'):value)+'</td>').join('')+'</tr>').join('');
 return '<!doctype html><html lang="ca"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>'+escape(report.title)+'</title><style>@page{size:A4 landscape;margin:12mm}body{font:10px Arial;color:#21354c}h1{font-size:20px}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{padding:4px;border-bottom:1px solid #dce4ee;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}p{overflow-wrap:anywhere}th:nth-child(1){width:17%}th:nth-child(2){width:12%}th:nth-child(3){width:10%}th:nth-child(4){width:22%}th:nth-child(5){width:11%}th:nth-child(6){width:10%}th:nth-child(7){width:11%}th:nth-child(8){width:7%}footer{margin-top:16px;font-size:9px}</style></head><body><h1>'+escape(report.title)+' · '+escape(company.name)+'</h1><p>Des de: '+escape(report.filters.from||'Sense límit')+' · Fins a: '+escape(report.filters.to||'Sense límit')+' · Cerca: '+escape(report.filters.search||'Tots')+' · Tipus: '+escape(({all:'Compra i venda',issued:'Venda',received:'Compra'})[report.filters.direction])+' · Estat: '+escape(documentStates[report.filters.status]||'Tots')+' · Sense data: '+(report.filters.undated?'inclosos':'exclosos')+'</p><p>'+report.rows.length+' documents</p>'+deliveryLabel+'<table><thead><tr>'+listColumns.map(column=>'<th>'+escape(column)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table><footer>Llistat de documents. Els documents originals es consulten individualment al programa. Imports en euros; el guió indica que no consta un import al registre del llistat.</footer></body></html>';
}
export function createDocumentListService(pool,companyId,{purchasesRead=false,render=renderInvoicePdf}={}){
 async function list(kind,query){
  const filters=listFilters(kind,query),sources=[];
  const add=(sql)=>sources.push({sql,params:[companyId]});
  if(kind==='factures'){
   add("SELECT 'invoice' AS source,i.id,i.exercise_id,i.direction,i.reference,'' AS source_name,i.invoice_date AS document_date,i.party_name,i.party_tax_id,a.code AS party_code,i.status,i.total_amount,0 AS version,(SELECT COUNT(*) FROM invoice_email_deliveries m WHERE m.company_id=i.company_id AND m.invoice_id=i.id) AS send_count,(SELECT MAX(m.sent_at) FROM invoice_email_deliveries m WHERE m.company_id=i.company_id AND m.invoice_id=i.id) AS last_sent_at FROM trade_invoices i LEFT JOIN accounts a ON a.company_id=i.company_id AND a.id=i.party_account_id WHERE i.company_id=?");
   add("SELECT 'proposal' AS source,d.id,d.exercise_id,d.direction,d.reference,d.source_name,d.invoice_date AS document_date,d.party_name,d.party_tax_id,'' AS party_code,d.status,d.total_amount,d.version,0 AS send_count,NULL AS last_sent_at FROM invoice_documents d WHERE d.company_id=? AND d.invoice_id IS NULL");
  }
  if(kind==='albarans'||kind==='tiquets'){
   const table=kind==='tiquets'?'sales_tickets':'sales_delivery_notes',source=kind==='tiquets'?'ticket':'sale_note';
   add("SELECT '"+source+"' AS source,d.id,NULL AS exercise_id,'issued' AS direction,d.reference,'' AS source_name,d.document_date,a.description AS party_name,JSON_UNQUOTE(JSON_EXTRACT(a.party_profile,'$.tax_id')) AS party_tax_id,a.code AS party_code,d.status,NULL AS total_amount,d.version,0 AS send_count,NULL AS last_sent_at FROM "+table+" d JOIN accounts a ON a.company_id=d.company_id AND a.id=d.customer_account_id WHERE d.company_id=?");
  }
  if(purchasesRead&&kind!=='tiquets'){
   const table=kind==='factures'?'purchase_invoices':'purchase_receipts',source=kind==='factures'?'purchase_invoice':'purchase_note';
   add("SELECT '"+source+"' AS source,d.id,NULL AS exercise_id,'received' AS direction,d.reference,'' AS source_name,d.document_date,a.description AS party_name,JSON_UNQUOTE(JSON_EXTRACT(a.party_profile,'$.tax_id')) AS party_tax_id,a.code AS party_code,d.status,NULL AS total_amount,d.version,0 AS send_count,NULL AS last_sent_at FROM "+table+" d LEFT JOIN accounts a ON a.company_id=d.company_id AND a.id=d.supplier_account_id WHERE d.company_id=?"+(kind==='factures'?' AND d.invoice_id IS NULL':''));
  }
  let where='1=1';const params=sources.flatMap(source=>source.params);
  for(const [key,operator]of [['from','>='],['to','<=']])if(filters[key]){where+=' AND (document_date'+operator+'?'+(filters.undated?' OR document_date IS NULL':'')+')';params.push(filters[key]);}
  if(!filters.undated)where+=' AND document_date IS NOT NULL';
  if(filters.delivery==='sent')where+=" AND source='invoice' AND send_count>0";else if(filters.delivery==='unsent')where+=' AND send_count=0';
  if(filters.direction!=='all'){where+=' AND direction=?';params.push(filters.direction);}if(filters.status!=='all'){where+=' AND status=?';params.push(filters.status);}
  if(filters.search){where+=" AND INSTR(CONCAT_WS(' ',reference,source_name,party_name,party_tax_id,party_code,document_date,DATE_FORMAT(document_date,'%d/%m/%Y')) COLLATE utf8mb4_unicode_ci,?)>0";params.push(filters.search);}
  const [found]=await pool.execute('SELECT * FROM ('+sources.map(source=>source.sql).join(' UNION ALL ')+') AS documents WHERE '+where+' ORDER BY document_date DESC,source,id DESC LIMIT 5001',params);
  const rows=found.slice(0,5000).map(row=>({...row,party_tax_id:row.party_tax_id==='null'?'':row.party_tax_id,key:row.source+':'+row.id}));return {title:documentListTitles[kind],filters,rows,truncated:found.length>5000,fingerprint:hash({companyId,kind,filters,rows})};
 }
 async function pdf(kind,query){
  const report=await list(kind,query);if(report.truncated)fail('DOCUMENT_LIST_TOO_LARGE');if(!report.rows.length)fail('DOCUMENT_LIST_EMPTY');if(report.fingerprint!==query.fingerprint)throw new HttpError(409,'DOCUMENT_LIST_CHANGED');
  const company=await createCompanyService(pool).getCompany(companyId),file=await render(documentListHtml(report,company));if((await list(kind,query)).fingerprint!==report.fingerprint)throw new HttpError(409,'DOCUMENT_LIST_CHANGED');return {file,filename:'llistat-'+kind+'-'+id(companyId)+'.pdf'};
 }
 return {list,pdf,async draft(kind,body){if(!body||typeof body!=='object')fail('INVOICE_EMAIL_INVALID');const {filters,fingerprint,...fields}=body,data=validateEmailDraft(fields);if(data.source==='original'||data.document_id)fail('INVOICE_EMAIL_INVALID');const result=await pdf(kind,{...filters,fingerprint});return {file:emailDraftMessage(data,result.file,result.filename),filename:result.filename.replace(/\.pdf$/,'.eml')};}};
}
