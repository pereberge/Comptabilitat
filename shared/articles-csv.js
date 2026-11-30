import {csvTable} from './csv-table.js';
import {articlePrice,articleTaxRate} from './article-prices.js';
export const articleCsvColumns=[['code','Codi'],['description','Descripció'],['unit_code','Unitat'],['sales_price','Preu venda sense IVA'],['tax_rate','Tipus IVA'],['active','Actiu'],['supplier_account_code','Compte proveïdor'],['supplier_code','Codi del proveïdor']];
const normalized=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export const articleCodeKey=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const invalid=code=>{throw new Error(code||'ARTICLE_CSV_INVALID');};
export function parseArticlesCsv(text){
 if(typeof text!=='string'||text.length>500000||text.includes('\uFFFD'))invalid('ARTICLE_CSV_SIZE');text=text.replace(/^\uFEFF/,'');let rows;
 const aliases=new Map(articleCsvColumns.flatMap(([key,label])=>[[normalized(key),key],[normalized(label),key]]));
 for(const separator of [';',',','\t'])try{const candidate=csvTable(text,separator);if(candidate[0]?.some(cell=>aliases.get(normalized(cell.trim()))==='code')){rows=candidate;break;}}catch{}
 if(!rows||rows.length<2)invalid();if(rows.length>251)invalid('ARTICLE_CSV_SIZE');const headers=rows.shift().map(cell=>aliases.get(normalized(cell.trim())));
 if(headers.some(key=>!key)||new Set(headers).size!==headers.length||['code','description','tax_rate'].some(key=>!headers.includes(key)))invalid('ARTICLE_CSV_HEADERS');
 const codes=new Set();return rows.map((cells,index)=>{const row=index+2;try{
  if(cells.length!==headers.length)invalid();const values=Object.fromEntries(headers.map((key,i)=>{let value=cells[i].trim();if(/^'(?:[=+@-]|0\d)/.test(value))value=value.slice(1);return [key,value];}));
  for(const [key,max,required]of [['code',60,true],['description',300,true],['unit_code',20,false],['supplier_account_code',32,false],['supplier_code',100,false]])if((required&&!values[key])||(values[key]||'').length>max||/[\u0000-\u001f\u007f]/.test(values[key]||''))invalid();
  const code=articleCodeKey(values.code);if(codes.has(code))invalid('ARTICLE_CSV_DUPLICATE');codes.add(code);
  const activeValue=normalized(values.active||'1');if(!['1','0','si','no','true','false'].includes(activeValue))invalid();
  if(!!values.supplier_code!==!!values.supplier_account_code)invalid('ARTICLE_CSV_SUPPLIER');
  return {row,code:values.code,description:values.description,unit_code:values.unit_code||'u',sales_price:articlePrice(values.sales_price),tax_rate:articleTaxRate(values.tax_rate),active:['1','si','true'].includes(activeValue)?1:0,supplier_account_code:values.supplier_account_code||'',supplier_code:values.supplier_code||''};
 }catch(error){return {row,error:error.message};}});
}
