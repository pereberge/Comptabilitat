import {date as validateQuoteDate} from './validation.js';
import {normalizeSalesFeatures} from '../../../shared/company-sales-features.js';
import {normalizePartyProfile as normalizePersonProfile,accountPartyType as personAccountType} from '../../../shared/account-party.js';
import {partyTaxId as personTaxId} from '../../../shared/party-identity.js';
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { HttpError } from '../middleware/errors.js';
import {validateCompanyBank} from './company-banks.js';
import { companyFormats } from '../../../shared/company-formats.js';
import {farmLotsOverlap} from '../../../shared/farm-lots.js';
import {calculateFarmSale} from '../../../shared/farm-sale-money.js';
import {transferAmounts,productionDecimal} from '../../../shared/farm-production.js';
import {reconciliationConcept,scaleReconciliationCounterLines} from '../../../shared/reconciliation-proposals.js';
import { normalizeVatInput,vatPeriod } from '../../../shared/vat-model.js';
import {accountPartyType,normalizePartyProfile} from '../../../shared/account-party.js';
import {normalizePartyPaymentProfile} from '../../../shared/party-payments.js';
import {normalizeSepaMandate} from '../../../shared/sepa.js';
import {normalizeCorporateTaxInput} from '../../../shared/corporate-tax.js';
import {installmentPeriod,normalizeInstallmentTaxInput} from '../../../shared/installment-tax.js';
import {normalizeReceivedInvoice} from '../integrations/invoice-contract.js';
import {normalizePayrollEmployee,normalizePayrollSettings,normalizePayrollInput,calculatePayroll,payrollCanonical} from '../../../shared/payroll.js';
import {purchaseBackupTables} from './purchase-backup.js';
import {treasuryBackupTables} from './treasury-backup.js';
import {articlePrice,articleTaxRate} from '../../../shared/article-prices.js';
import {purchaseLine,purchaseNumber} from '../../../shared/purchases.js';
import {normalizeSalesQuote} from './sales-quotes.js';
import {normalizeSalesTicket} from './sales-tickets.js';
import {normalizeSalesDeliveryNote} from './sales-delivery-notes.js';
import {calculateInvoice} from '../../../shared/invoice-money.js';

export const MAX_BACKUP_FILE = 100 * 1024 * 1024;
export const MAX_BACKUP_JSON = 256 * 1024 * 1024;
export const TABLES = {
 companies: { key: ['id'], refs: {} },
 company_details: { key: ['company_id'], refs: {} },
 company_logos: { key: ['company_id'], refs: {} },
 payroll_settings:{key:['config_key'],refs:{}},
 vat_drafts: { key: ['tax_year','frequency','period'], refs: {} },
 accounting_exercises: { key: ['start_date','end_date'], refs: {} },
 corporate_tax_drafts: {key:['exercise_id'],refs:{exercise_id:'accounting_exercises'}},
 installment_tax_drafts:{key:['exercise_id','tax_year','period'],refs:{exercise_id:'accounting_exercises'}},
 accounts: { key: ['code'], refs: { parent_id:'accounts' } },
 people:{key:['request_id'],refs:{}},
 person_accounts:{key:['account_id'],refs:{person_id:'people',account_id:'accounts'}},
 payroll_employees:{key:['code'],refs:{}},
 bank_connections: { key: ['iban'], refs: { account_id:'accounts' } },
 company_banks:{key:['bank_id'],refs:{}},
 bank_reconciliation_rules: {key:['bank_account_id','concept_key','direction'],refs:{bank_account_id:'accounts'}},
 suppliers: { key: ['code'], refs: { account_id:'accounts' } },
 company_documents: { key: ['request_id'], refs: {} },
 pig_farms: { key: ['code'], refs: {} },
 farm_lots: { key: ['farm_id','code'], refs: {farm_id:'pig_farms'} },
 farm_sales: { key: ['request_id'], refs: {exercise_id:'accounting_exercises',lot_id:'farm_lots'} },
 farm_deaths: { key: ['request_id'], refs: {exercise_id:'accounting_exercises',lot_id:'farm_lots'} },
 farm_care_costs: { key: ['request_id'], refs: {exercise_id:'accounting_exercises',lot_id:'farm_lots'} },
 farm_feed_transfers: { key: ['request_id'], refs: {exercise_id:'accounting_exercises',source_lot_id:'farm_lots',destination_lot_id:'farm_lots'} },
 farm_documents: { key: ['source_sha256'], refs: {} },
 farm_invoices: { key: ['supplier_tax_id','reference'], refs: { exercise_id:'accounting_exercises',document_id:'farm_documents' } },
 farm_cost_lines: { key: ['invoice_id','position'], refs: { invoice_id:'farm_invoices',farm_id:'pig_farms',lot_id:'farm_lots' } },
 journal_imports: { key: ['exercise_id','id'], refs: { exercise_id:'accounting_exercises' } },
 exercise_operations: { key: ['request_id'], refs: { exercise_id:'accounting_exercises',source_exercise_id:'accounting_exercises' } },
 journal_entries: { key: ['request_id'], refs: { exercise_id:'accounting_exercises',import_id:'journal_imports',exercise_operation_id:'exercise_operations',cancelled_by_operation_id:'exercise_operations' } },
 journal_lines: { key: ['entry_id','position'], refs: { entry_id:'journal_entries',account_id:'accounts' } },
 payroll_slips:{key:['request_id'],refs:{exercise_id:'accounting_exercises',employee_id:'payroll_employees',entry_id:'journal_entries',reversal_entry_id:'journal_entries'}},
 trade_invoices: { key: ['request_id'], refs: { exercise_id:'accounting_exercises',party_account_id:'accounts',offset_account_id:'accounts',vat_account_id:'accounts',withholding_account_id:'accounts',entry_id:'journal_entries',void_entry_id:'journal_entries' } },
 trade_invoice_lines: { key: ['invoice_id','position'], refs: { invoice_id:'trade_invoices' } },
 invoice_email_deliveries:{key:['request_id'],refs:{invoice_id:'trade_invoices'}},
 portfolio_receipts: { key: ['invoice_id','position'], refs: { invoice_id:'trade_invoices' } },
 portfolio_settlements: { key: ['request_id'], refs: { exercise_id:'accounting_exercises',receipt_id:'portfolio_receipts',bank_account_id:'accounts',entry_id:'journal_entries',reversal_entry_id:'journal_entries' } },
 bank_remittances:{key:['request_id'],refs:{}},
 invoice_documents: { key: ['exercise_id','source_sha256'], refs: { exercise_id:'accounting_exercises',invoice_id:'trade_invoices',entry_id:'journal_entries' } },
 bank_reconciliations: { key: ['exercise_id','account_id','source_sha256'], refs: { exercise_id:'accounting_exercises',account_id:'accounts' } },
 integration_received_invoices: { key: ['source_system','external_id'], refs: {exercise_id:'accounting_exercises',supplier_account_id:'accounts',invoice_id:'trade_invoices',entry_id:'journal_entries'} },
 supplier_expense_preferences: {key:['supplier_tax_id'],refs:{expense_account_id:'accounts'}},
 ...purchaseBackupTables,
 sales_delivery_notes:{key:['request_id'],refs:{customer_account_id:'accounts'}},
 sales_delivery_note_lines:{key:['document_id','position'],refs:{document_id:'sales_delivery_notes',item_id:'purchase_items'}},
 sales_quotes:{key:['request_id'],refs:{customer_account_id:'accounts'}},
 sales_quote_lines:{key:['document_id','position'],refs:{document_id:'sales_quotes',item_id:'purchase_items'}},
 sales_tickets:{key:['request_id'],refs:{customer_account_id:'accounts'}},
 sales_ticket_lines:{key:['document_id','position'],refs:{document_id:'sales_tickets',item_id:'purchase_items'}},
 sales_ticket_delivery_notes:{key:['ticket_id'],refs:{ticket_id:'sales_tickets',note_id:'sales_delivery_notes'}},
 sales_delivery_note_invoices:{key:['note_id','invoice_id'],refs:{note_id:'sales_delivery_notes',invoice_id:'trade_invoices'}},
 ...treasuryBackupTables,
};
export const TABLE_ORDER = Object.keys(TABLES);
export const SHARED = new Set(['companies','company_details','company_logos','vat_drafts','accounts','bank_connections','bank_reconciliation_rules','bank_remittances','suppliers','company_documents','pig_farms','farm_lots','farm_documents','integration_received_invoices','supplier_expense_preferences','payroll_settings','payroll_employees']);
export const FARM_TABLES = new Set(['pig_farms','farm_lots','farm_sales','farm_deaths','farm_care_costs','farm_feed_transfers','farm_documents','farm_invoices','farm_cost_lines']);
export const OPTIONAL_TABLES=new Set([...FARM_TABLES,'integration_received_invoices','supplier_expense_preferences','bank_reconciliation_rules','vat_drafts','bank_remittances','corporate_tax_drafts','installment_tax_drafts','payroll_settings','payroll_employees','payroll_slips']);
OPTIONAL_TABLES.add('invoice_email_deliveries');
for(const table of ['people','person_accounts','sales_quotes','sales_quote_lines']){SHARED.add(table);OPTIONAL_TABLES.add(table);}
SHARED.add('company_banks');OPTIONAL_TABLES.add('company_banks');
for(const table of Object.keys(treasuryBackupTables)){SHARED.add(table);OPTIONAL_TABLES.add(table);}
for(const table of Object.keys(purchaseBackupTables)){SHARED.add(table);OPTIONAL_TABLES.add(table);}
for(const table of ['sales_delivery_notes','sales_delivery_note_lines','sales_delivery_note_invoices','sales_tickets','sales_ticket_lines','sales_ticket_delivery_notes']){SHARED.add(table);OPTIONAL_TABLES.add(table);}
export const fail = (code, status=400) => { throw new HttpError(status, code); };
export const sha = value => createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex');
export const encodeRow = row => Object.fromEntries(Object.entries(row).map(([key,value])=>[key,Buffer.isBuffer(value)?{$binary_base64:value.toString('base64')}:value]));
const plain = value => value!==null&&typeof value==='object'&&!Array.isArray(value);
const identity = row => row?.id ?? row?.company_id;
export function sealBackup(data) { return {...data,checksum:sha(data)}; }
export function packBackup(data) {
 const buffer=Buffer.from(JSON.stringify(data));
 if(buffer.length>MAX_BACKUP_JSON)fail('BACKUP_TOO_LARGE',413);
 const file=gzipSync(buffer);
 if(file.length>MAX_BACKUP_FILE)fail('BACKUP_TOO_LARGE',413);
 return file;
}
export function readBackup(buffer) {
 if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>MAX_BACKUP_FILE)fail('BACKUP_INVALID_FILE');
 let data;
 try {
  const decoded=buffer[0]===0x1f&&buffer[1]===0x8b?gunzipSync(buffer,{maxOutputLength:MAX_BACKUP_JSON}):buffer;
  if(decoded.length>MAX_BACKUP_JSON)fail('BACKUP_TOO_LARGE',413);
  data=JSON.parse(decoded.toString('utf8'));
 } catch(error) { if(error instanceof HttpError)throw error;fail('BACKUP_INVALID_FILE'); }
 if(!plain(data)||data.format!=='contabilitat-backup'||data.version!==1)fail('BACKUP_INVALID_FILE');
 const {checksum,...content}=data;
 if(typeof checksum!=='string'||checksum!==sha(content))fail('BACKUP_CHECKSUM');
 // Match the numeric lot naming migration when reading a pre-026 archive.
 if(!Object.hasOwn(data.tables||{},'farm_care_costs')&&Array.isArray(data.tables?.farm_lots)&&Array.isArray(data.tables?.pig_farms)){
  for(const lot of data.tables.farm_lots){if(!plain(lot))continue;const farm=data.tables.pig_farms.find(row=>plain(row)&&row.id===lot.farm_id);if(typeof farm?.code!=='string'||! /^[1-9]\d{0,8}$/.test(String(lot.code)))continue;const code=farm.code+'-'+lot.code;if(!data.tables.farm_lots.some(other=>plain(other)&&other!==lot&&other.farm_id===lot.farm_id&&other.code===code))lot.code=code;}
 }
 // Add wholly absent farm tables from older archives after verifying their original checksum.
 for(const table of OPTIONAL_TABLES)if([data.tables,data.references,data.schema].every(section=>plain(section)&&!Object.hasOwn(section,table))){data.tables[table]=[];data.references[table]=[];data.schema[table]=[];}
 validateBackup(data);
 return data;
}
export function binaryValue(value) {
 if(!plain(value)||Object.keys(value).join()!=='$binary_base64'||typeof value.$binary_base64!=='string')fail('BACKUP_INVALID_FILE');
 const decoded=Buffer.from(value.$binary_base64,'base64');
 if(decoded.toString('base64')!==value.$binary_base64||decoded.length>16*1024*1024)fail('BACKUP_INVALID_FILE');
 return decoded;
}
const money = value => {
 if(typeof value!=='string'||! /^-?\d{1,22}\.\d{2}$/.test(value))fail('BACKUP_INVALID_ACCOUNTING');
 return BigInt(value.replace('.',''));
};
export function validateBackup(data) {
 if(!plain(data.tables)||!plain(data.references)||!plain(data.schema)||!plain(data.scope)||!['company','exercise','exercises'].includes(data.scope.kind))fail('BACKUP_INVALID_FILE');
 for(const section of [data.tables,data.references,data.schema])if(Object.keys(section).some(table=>!Object.hasOwn(TABLES,table)))fail('BACKUP_INVALID_FILE');
 const company=data.tables.companies?.[0];
 if(data.tables.companies?.length!==1||!Number.isSafeInteger(company?.id)||company.id<1||typeof company.name!=='string')fail('BACKUP_INVALID_FILE');
 if(company.business_format!==undefined&&!companyFormats.includes(company.business_format))fail('BACKUP_INVALID_FILE');
 const indexes={},owned={};let total=0;
 for(const table of TABLE_ORDER){
  if(!Array.isArray(data.tables[table])||!Array.isArray(data.references[table])||!Array.isArray(data.schema[table]))fail('BACKUP_INVALID_FILE');
  const index=new Map();indexes[table]=index;owned[table]=new Set(data.tables[table].map(identity));
  for(const row of [...data.tables[table],...data.references[table]]){
   if(!plain(row)||!Number.isSafeInteger(identity(row))||identity(row)<1||index.has(identity(row))||(table!=='companies'&&row.company_id!==company.id))fail('BACKUP_INVALID_FILE');
   if(Object.keys(row).some(key=>!data.schema[table].includes(key)||['__proto__','constructor','prototype'].includes(key)))fail('BACKUP_INVALID_FILE');
   index.set(identity(row),row);if(++total>300000)fail('BACKUP_TOO_LARGE',413);
  }
 }
 for(const row of data.tables.integration_received_invoices){
  let normalized;try{normalized=normalizeReceivedInvoice(row.payload);}catch{fail('BACKUP_INVALID_ACCOUNTING');}
  const {companyExternalId,...canonical}=normalized.payload;
  if(sha(canonical)!==row.payload_hash)fail('BACKUP_CHECKSUM');
  const fields={source_system:canonical.sourceSystem,external_id:canonical.externalId,supplier_name:canonical.supplier.name,supplier_tax_id:canonical.supplier.taxId,invoice_number:canonical.invoiceNumber,fiscal_number:normalized.fiscalNumber,invoice_date:canonical.invoiceDate,due_date:canonical.dueDate,currency:canonical.currency,invoice_type:canonical.invoiceType,base_total:normalized.baseTotal,tax_total:normalized.taxTotal,withholding_total:normalized.withholdingTotal,total_amount:canonical.total,document_external_id:canonical.documentExternalId};
  if(Object.entries(fields).some(([field,value])=>row[field]!==value))fail('BACKUP_INVALID_ACCOUNTING');
 }
 if(!data.tables.accounting_exercises.length||data.scope.kind==='exercise'&&(data.tables.accounting_exercises.length!==1||data.scope.exercise_id!==data.tables.accounting_exercises[0].id))fail('BACKUP_INVALID_FILE');
 if(data.scope.kind==='exercises'){
  const ids=data.scope.exercise_ids;
  if(!Array.isArray(ids)||ids.length<2||ids.length>1000||new Set(ids).size!==ids.length||ids.some(value=>!Number.isSafeInteger(value)||value<1)||ids.length!==data.tables.accounting_exercises.length||data.tables.accounting_exercises.some(row=>!ids.includes(row.id)))fail('BACKUP_INVALID_FILE');
 }
 const periods=new Map(data.tables.accounting_exercises.map(row=>[row.id,row]));
 for(const row of [...data.tables.company_banks,...data.references.company_banks]){try{validateCompanyBank(row);if(!Number.isSafeInteger(row.version)||row.version<1)throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const row of data.tables.payroll_settings){try{normalizePayrollSettings(row.payload);if(row.config_key!=='general'||!Number.isSafeInteger(row.version)||row.version<1)throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const row of data.tables.payroll_employees){try{const profile=normalizePayrollEmployee(row.profile);if(profile.code!==row.code||profile.name!==row.name||!Number.isSafeInteger(row.version)||row.version<1)throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const row of data.tables.payroll_slips){try{
  const input=normalizePayrollInput(row.input),employee=normalizePayrollEmployee(row.employee_snapshot.profile),calculation=calculatePayroll(employee,input,row.employer_snapshot),period=periods.get(row.exercise_id);
  if(!period||input.period_from!==row.period_from||input.period_to!==row.period_to||input.kind!==row.kind||row.period_from<period.start_date||row.period_to>period.end_date||!['draft','posted','voided'].includes(row.status)||row.status==='draft'&&(row.entry_id||row.reversal_entry_id)||row.status!=='draft'&&!row.entry_id||row.status==='voided'&&!row.reversal_entry_id||!Number.isSafeInteger(row.version)||row.version<1||payrollCanonical(calculation)!==payrollCanonical(row.calculation))throw new Error();
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const table of TABLE_ORDER)for(const row of [...data.tables[table],...data.references[table]]){
  for(const [field,target]of Object.entries(TABLES[table].refs))if(row[field]!=null&&!indexes[target].has(row[field]))fail('BACKUP_BROKEN_LINKS');
  if(!SHARED.has(table)&&row.exercise_id!=null&&owned[table].has(identity(row))&&!periods.has(row.exercise_id))fail('BACKUP_INVALID_FILE');
  if(owned[table].has(identity(row))&&table==='journal_lines'&&!owned.journal_entries.has(row.entry_id))fail('BACKUP_BROKEN_LINKS');
  if(owned[table].has(identity(row))&&['trade_invoice_lines','portfolio_receipts','invoice_email_deliveries'].includes(table)&&!owned.trade_invoices.has(row.invoice_id))fail('BACKUP_BROKEN_LINKS');
  if(owned[table].has(identity(row))&&table==='farm_cost_lines'&&!owned.farm_invoices.has(row.invoice_id))fail('BACKUP_BROKEN_LINKS');
 }
 const personTaxes=new Set();
 for(const person of [...data.tables.people,...data.references.people]){try{
  const profile=normalizePersonProfile(person.profile),tax=personTaxId(profile.tax_id)||null;
  if(person.active!==undefined&&![0,1].includes(person.active))throw new Error();
   if(person.tax_key!==tax||!Number.isSafeInteger(person.version)||person.version<1||tax&&personTaxes.has(tax))throw new Error();if(tax)personTaxes.add(tax);
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const link of [...data.tables.person_accounts,...data.references.person_accounts]){try{
  const person=indexes.people.get(link.person_id),account=indexes.accounts.get(link.account_id);
  if(!personAccountType(account)||JSON.stringify(normalizePersonProfile(person.profile))!==JSON.stringify(normalizePersonProfile(account.party_profile)))throw new Error();
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 const emailSequences=new Map();
 for(const row of [...data.tables.invoice_email_deliveries,...data.references.invoice_email_deliveries]){
  const content=binaryValue(row.eml_content);
  if(!Number.isSafeInteger(row.send_number)||row.send_number<1||row.is_copy!==(row.send_number===1?0:1)||!['generated','original'].includes(row.source)||typeof row.eml_filename!=='string'||!/^[A-Za-z0-9._-]+\.eml$/.test(row.eml_filename)||sha(content)!==row.eml_sha256||!content.toString('utf8',0,64).startsWith('X-Unsent: 1\r\n')||typeof row.request_id!=='string'||!/^[a-f0-9-]{36}$/i.test(row.request_id)||typeof row.request_hash!=='string'||!/^[a-f0-9]{64}$/i.test(row.request_hash))fail('BACKUP_INVALID_ACCOUNTING');
  if(!emailSequences.has(row.invoice_id))emailSequences.set(row.invoice_id,[]);emailSequences.get(row.invoice_id).push(row.send_number);
 }
 for(const sequence of emailSequences.values())if(sequence.sort((a,b)=>a-b).some((number,index)=>number!==index+1))fail('BACKUP_INVALID_ACCOUNTING');
 for(const row of [...data.tables.purchase_items,...data.references.purchase_items]){try{articlePrice(row.sales_price);articleTaxRate(row.tax_rate);}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const table of ['purchase_order_lines','purchase_receipt_lines','purchase_invoice_lines','sales_delivery_note_lines'])for(const row of [...data.tables[table],...data.references[table]]){try{purchaseLine(row,{unpriced:true});}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 const salesLines=new Map();
 for(const line of [...data.tables.sales_delivery_note_lines,...data.references.sales_delivery_note_lines]){if(!salesLines.has(line.document_id))salesLines.set(line.document_id,[]);salesLines.get(line.document_id).push(line);}
 for(const row of [...data.tables.sales_delivery_notes,...data.references.sales_delivery_notes]){try{
  normalizeSalesDeliveryNote({...row,lines:salesLines.get(row.id)||[]});
  const customer=indexes.accounts.get(row.customer_account_id);
  if(customer?.kind!=='subaccount'||!['430','440'].some(prefix=>customer.code.startsWith(prefix))||!['draft','confirmed','cancelled'].includes(row.status)||!Number.isSafeInteger(row.version)||row.version<1||row.status==='cancelled'&&!row.cancel_reason?.trim())throw new Error();
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const company of data.tables.companies){try{
  const body={};for(const key of ['delivery_notes_enabled','sales_tickets_enabled'])if(Object.hasOwn(company,key)){if(![true,false,0,1].includes(company[key]))throw new Error();body[key]=!!company[key];}normalizeSalesFeatures(body);
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 const quoteLines=new Map();
 for(const line of [...data.tables.sales_quote_lines,...data.references.sales_quote_lines]){if(!quoteLines.has(line.document_id))quoteLines.set(line.document_id,[]);quoteLines.get(line.document_id).push(line);}
 for(const quote of [...data.tables.sales_quotes,...data.references.sales_quotes]){try{
  normalizeSalesQuote({...quote,lines:quoteLines.get(quote.id)||[]});const customer=indexes.accounts.get(quote.customer_account_id);
  if(!personAccountType(customer)||personAccountType(customer)!=='customer'||!['draft','confirmed','accepted','cancelled'].includes(quote.status)||!Number.isSafeInteger(quote.version)||quote.version<1)throw new Error();
  if(quote.status==='cancelled'&&!quote.cancel_reason?.trim())throw new Error();
  if(quote.status==='accepted'&&!quote.accepted_on)throw new Error();
  if(quote.accepted_on)validateQuoteDate(quote.accepted_on);
  if(quote.accepted_on&&(quote.accepted_on<quote.document_date||quote.accepted_on>quote.valid_until||!/^\d{4}-\d{2}-\d{2}$/.test(quote.accepted_on)))throw new Error();
  if(['confirmed','accepted'].includes(quote.status)||quote.accepted_on||quote.confirmed_by){if(!quote.customer_snapshot?.name||!quote.issuer_snapshot?.name||quote.issuer_snapshot.id!==quote.company_id)throw new Error();}
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 const ticketLines=new Map(),ticketSources=new Map();
 for(const line of [...data.tables.sales_ticket_lines,...data.references.sales_ticket_lines]){if(!ticketLines.has(line.document_id))ticketLines.set(line.document_id,[]);ticketLines.get(line.document_id).push(line);}
 for(const ticket of [...data.tables.sales_tickets,...data.references.sales_tickets]){try{
  normalizeSalesTicket({...ticket,lines:(ticketLines.get(ticket.id)||[]).sort((a,b)=>a.position-b.position)});
  const customer=indexes.accounts.get(ticket.customer_account_id);
  if(customer?.kind!=='subaccount'||!['430','440'].some(prefix=>customer.code.startsWith(prefix))||!['draft','confirmed','cancelled'].includes(ticket.status)||!Number.isSafeInteger(ticket.version)||ticket.version<1||ticket.status==='cancelled'&&!ticket.cancel_reason?.trim())throw new Error();
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 const seenTickets=new Set();
 for(const link of [...data.tables.sales_ticket_delivery_notes,...data.references.sales_ticket_delivery_notes]){try{
  const ticket=indexes.sales_tickets.get(link.ticket_id),note=indexes.sales_delivery_notes.get(link.note_id);
  if(seenTickets.has(ticket.id)||ticket.status!=='confirmed'||ticket.customer_account_id!==note.customer_account_id||ticket.document_date>note.document_date||!Number.isSafeInteger(link.source_version)||link.source_version<1||link.source_version>=ticket.version||!/^[a-f0-9]{64}$/.test(link.source_hash))throw new Error();
  seenTickets.add(ticket.id);if(!ticketSources.has(note.id))ticketSources.set(note.id,[]);ticketSources.get(note.id).push({ticket,position:link.position});
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const [noteId,tickets]of ticketSources){try{
  const note=indexes.sales_delivery_notes.get(noteId),ordered=tickets.sort((a,b)=>a.position-b.position);
  if(ordered.some((source,index)=>source.position!==index+1))throw new Error();
  const lines=ordered.flatMap(source=>ticketLines.get(source.ticket.id));
  const expected=normalizeSalesDeliveryNote({...note,lines}).lines,actual=normalizeSalesDeliveryNote({...note,lines:(salesLines.get(noteId)||[]).sort((a,b)=>a.position-b.position)}).lines;
  if(JSON.stringify(expected)!==JSON.stringify(actual))throw new Error();
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 const salesInvoices=new Map(),activeSalesNotes=new Set();
 for(const link of [...data.tables.sales_delivery_note_invoices,...data.references.sales_delivery_note_invoices]){try{
  const note=indexes.sales_delivery_notes.get(link.note_id),invoice=indexes.trade_invoices.get(link.invoice_id);
  if(invoice.direction!=='issued'||invoice.party_account_id!==note.customer_account_id||!Number.isSafeInteger(link.source_version)||link.source_version<1||link.source_version>=note.version||!/^[a-f0-9]{64}$/.test(link.source_hash)||!Array.isArray(link.invoice_lines)||!link.invoice_lines.length||link.invoice_lines.length>40||note.status!=='confirmed'&&!(note.status==='cancelled'&&invoice.status==='void'))throw new Error();
  if(invoice.status!=='void'){if(activeSalesNotes.has(note.id))throw new Error();activeSalesNotes.add(note.id);}
  if(!salesInvoices.has(invoice.id))salesInvoices.set(invoice.id,[]);
  for(const line of link.invoice_lines){const amount=purchaseLine(line);if(amount.base!==line.base||amount.tax_amount!==line.tax_amount||typeof line.invoice_description!=='string'||!line.invoice_description.trim()||line.invoice_description.length>200)throw new Error();salesInvoices.get(invoice.id).push({description:line.invoice_description,base:amount.base,tax_rate:amount.tax_rate});}
 }catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const [invoiceId,lines]of salesInvoices){try{const totals=calculateInvoice(lines),invoice=indexes.trade_invoices.get(invoiceId);if(totals.base_total!==invoice.base_total||totals.tax_total!==invoice.tax_total)throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const row of [...data.tables.purchase_order_receipts,...data.tables.purchase_invoice_links]){try{if(purchaseNumber(row.quantity)<=0n)throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const table of Object.keys(treasuryBackupTables))for(const row of [...data.tables[table],...data.references[table]]){
  if(!Number.isSafeInteger(row.version)||row.version<1)fail('BACKUP_INVALID_ACCOUNTING');
  if(row.bank_account_id!=null){const account=indexes.accounts.get(row.bank_account_id);if(account?.kind!=='subaccount'||!account.code.startsWith('572'))fail('BACKUP_INVALID_ACCOUNTING');}
  if(table==='treasury_plans'){
   if(!['issued','received'].includes(row.direction)||!['pending','linked','cancelled'].includes(row.status)||!/^\d{4}-\d{2}-\d{2}$/.test(row.expected_date)||!Number.isFinite(Date.parse(row.expected_date))||new Date(row.expected_date+'T00:00:00Z').toISOString().slice(0,10)!==row.expected_date||typeof row.description!=='string'||!row.description.trim()||row.description.length>200||money(row.amount)<=0n||(row.status==='linked')!==(row.linked_receipt_id!=null))fail('BACKUP_INVALID_ACCOUNTING');
  }
 }
 const codes=new Set();
 for(const account of [...data.tables.accounts,...data.references.accounts])if(account.sepa_mandate!=null){try{if(accountPartyType(account)!=='customer')throw new Error();normalizeSepaMandate(account.sepa_mandate);}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const receipt of [...data.tables.portfolio_receipts,...data.references.portfolio_receipts])if(receipt.split_history!=null){
  if(!Array.isArray(receipt.split_history))fail('BACKUP_INVALID_ACCOUNTING');
  for(const split of receipt.split_history){
   if(!plain(split)||!Array.isArray(split.parts)||split.parts.length<2||split.parts.length>60||!plain(split.before)||typeof split.request_id!=='string'||! /^[a-f0-9]{64}$/.test(split.request_hash)||new Set(split.parts.map(row=>row.receipt_id)).size!==split.parts.length)fail('BACKUP_INVALID_ACCOUNTING');
   if(split.parts.some(row=>indexes.portfolio_receipts.get(row.receipt_id)?.invoice_id!==receipt.invoice_id||money(row.amount)<=0n)||split.parts.reduce((sum,row)=>sum+money(row.amount),0n)!==money(split.before.amount)-money(split.before.paid_amount))fail('BACKUP_INVALID_ACCOUNTING');
  }
 }
 for(const remittance of data.tables.bank_remittances){
  if(!['issued','received'].includes(remittance.direction)||!['prepared','cancelled','archived'].includes(remittance.status)||!Array.isArray(remittance.receipt_ids)||remittance.receipt_ids.some(value=>!Number.isSafeInteger(value)||value<1)||new Set(remittance.receipt_ids).size!==remittance.receipt_ids.length||!plain(remittance.snapshot)||!Array.isArray(remittance.snapshot.items)||!remittance.snapshot.items.length||remittance.snapshot.items.length>1000||!plain(remittance.snapshot.bank)||! /^[A-Za-z0-9.-]+\.xml$/.test(remittance.filename))fail('BACKUP_INVALID_FILE');
  if(sha(binaryValue(remittance.xml_content))!==remittance.xml_sha256)fail('BACKUP_CHECKSUM');
  if(remittance.snapshot.items.reduce((sum,row)=>sum+money(row.amount),0n)!==money(remittance.snapshot.total))fail('BACKUP_INVALID_ACCOUNTING');
 }
 for(const account of [...data.tables.accounts,...data.references.accounts])if(account.payment_profile!=null){try{if(!accountPartyType(account))throw new Error();normalizePartyPaymentProfile(account.payment_profile);}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const invoice of [...data.tables.trade_invoices,...data.references.trade_invoices])if(invoice.payment_snapshot!=null){try{normalizePartyPaymentProfile(invoice.payment_snapshot);}catch{fail('BACKUP_INVALID_ACCOUNTING');}}
 for(const account of [...data.tables.accounts,...data.references.accounts])if(account.party_profile!=null){
  try{if(!accountPartyType(account))throw new Error();normalizePartyProfile(account.party_profile);}catch{fail('BACKUP_INVALID_ACCOUNTING');}
 }
 for(const invoice of [...data.tables.trade_invoices,...data.references.trade_invoices])if(invoice.party_snapshot!=null){
  try{const profile=normalizePartyProfile(invoice.party_snapshot);if(['name','tax_id','address','email'].some(key=>profile[key]!==invoice['party_'+key]))throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}
 }
 for(const draft of data.tables.vat_drafts){
  try{vatPeriod({year:draft.tax_year,frequency:draft.frequency,period:draft.period});normalizeVatInput(draft.payload);if(!Number.isSafeInteger(draft.version)||draft.version<1)throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}
 }
 for(const draft of data.tables.corporate_tax_drafts){
  try{normalizeCorporateTaxInput(draft.payload);if(!Number.isSafeInteger(draft.version)||draft.version<1)throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}
 }
 for(const draft of data.tables.installment_tax_drafts){
  try{installmentPeriod(periods.get(draft.exercise_id),{year:draft.tax_year,period:draft.period});normalizeInstallmentTaxInput(draft.payload);if(!Number.isSafeInteger(draft.version)||draft.version<1)throw new Error();}catch{fail('BACKUP_INVALID_ACCOUNTING');}
 }
 for(const rule of data.tables.bank_reconciliation_rules){
  if(typeof rule.concept!=='string'||rule.concept.length>200||rule.concept_key!==reconciliationConcept(rule.concept)||rule.concept_key.length<3||!['in','out'].includes(rule.direction)||indexes.accounts.get(rule.bank_account_id)?.kind!=='subaccount')fail('BACKUP_INVALID_ACCOUNTING');
  const value=money(rule.bank_amount);if(!value||(value<0n)!==(rule.direction==='out'))fail('BACKUP_INVALID_ACCOUNTING');
  try{scaleReconciliationCounterLines(rule.counter_lines,rule.bank_amount,rule.bank_amount);}catch{fail('BACKUP_INVALID_ACCOUNTING');}
  if(new Set(rule.counter_lines.map(line=>line.account_id)).size!==rule.counter_lines.length||rule.counter_lines.some(line=>line.account_id===rule.bank_account_id||indexes.accounts.get(line.account_id)?.kind!=='subaccount'))fail('BACKUP_BROKEN_LINKS');
 }
 for(const report of data.tables.bank_reconciliations){
  const posted=report.snapshot?.posted_movements;if(posted!==undefined){if(!Array.isArray(posted)||posted.length>10000)fail('BACKUP_INVALID_ACCOUNTING');for(const movement of posted)if(indexes.journal_entries.get(movement.entry_id)?.exercise_id!==report.exercise_id)fail('BACKUP_BROKEN_LINKS');}
  const manual=report.snapshot?.manual_proposals;if(manual===undefined)continue;if(!Array.isArray(manual)||manual.length>10000)fail('BACKUP_INVALID_ACCOUNTING');
  for(const proposal of manual){try{scaleReconciliationCounterLines(proposal.counter_lines,proposal.bank_amount,proposal.bank_amount);}catch{fail('BACKUP_INVALID_ACCOUNTING');}if(proposal.counter_lines.some(line=>line.account_id===report.account_id||indexes.accounts.get(line.account_id)?.kind!=='subaccount'))fail('BACKUP_BROKEN_LINKS');}
 }
 const lots=data.tables.farm_lots;
 for(const [index,lot]of lots.entries()){
  try{for(const field of ['entry_kg_per_pig','entry_price_per_pig','feed_opening_kg','feed_closing_kg'])if(lot[field]!=null)productionDecimal(lot[field],field==='entry_price_per_pig'?2:3,{positive:field==='entry_kg_per_pig'});}catch{fail('BACKUP_INVALID_ACCOUNTING');}
  if(lot.entry_cost_included!==undefined&&![0,1].includes(lot.entry_cost_included))fail('BACKUP_INVALID_ACCOUNTING');
  if(lot.exit_date&&lot.exit_date<lot.entry_date)fail('BACKUP_INVALID_ACCOUNTING');
  if(lots.slice(0,index).some(other=>other.farm_id===lot.farm_id&&(other.code===lot.code||!other.exit_date&&!lot.exit_date||farmLotsOverlap(other,lot))))fail('BACKUP_INVALID_ACCOUNTING');
 }
 for(const line of data.tables.farm_cost_lines){
  if(line.lot_id!=null&&indexes.farm_lots.get(line.lot_id)?.farm_id!==line.farm_id)fail('BACKUP_BROKEN_LINKS');
  if(line.lot_assignment!==undefined&&(!['auto','manual','unassigned'].includes(line.lot_assignment)||(line.lot_assignment==='manual')!==(line.lot_id!=null)))fail('BACKUP_INVALID_ACCOUNTING');
 }
 for(const sale of data.tables.farm_sales){
  let calculated;try{calculated=calculateFarmSale(sale);}catch{fail('BACKUP_INVALID_ACCOUNTING');}
  const period=periods.get(sale.exercise_id);
  if(!period||sale.sale_date<period.start_date||sale.sale_date>period.end_date||calculated.total_kg!==sale.total_kg||calculated.total_amount!==sale.total_amount||![0,1].includes(sale.voided))fail('BACKUP_INVALID_ACCOUNTING');
 }
 for(const [name,dateField]of [['farm_deaths','event_date'],['farm_feed_transfers','event_date']])for(const event of data.tables[name]){
  const period=periods.get(event.exercise_id);if(!period||event[dateField]<period.start_date||event[dateField]>period.end_date||![0,1].includes(event.voided))fail('BACKUP_INVALID_ACCOUNTING');
  if(name==='farm_deaths'){if(!Number.isInteger(event.pigs)||event.pigs<1||event.pigs>10000000)fail('BACKUP_INVALID_ACCOUNTING');}
  else{let amounts;try{amounts=transferAmounts(event);}catch{fail('BACKUP_INVALID_ACCOUNTING');}if(event.source_lot_id===event.destination_lot_id||amounts.total_amount!==event.total_amount)fail('BACKUP_INVALID_ACCOUNTING');}
 }
 for(const row of data.tables.farm_care_costs){const period=periods.get(row.exercise_id);if(!period||row.event_date<period.start_date||row.event_date>period.end_date||money(row.amount)<=0n||![0,1].includes(row.voided))fail('BACKUP_INVALID_ACCOUNTING');}
 for(const row of data.tables.accounts){
  if(typeof row.code!=='string'||!/^[1-9]\d*$/.test(row.code)||codes.has(row.code)||!['account','subaccount'].includes(row.kind))fail('BACKUP_INVALID_ACCOUNTING');
  codes.add(row.code);
  if(row.parent_id!=null){const parent=indexes.accounts.get(row.parent_id);if(parent.kind!=='account'||!row.code.startsWith(parent.code)||parent.code.length>=row.code.length)fail('BACKUP_INVALID_ACCOUNTING');}
 }
 const byEntry=new Map(),byInvoice=new Map(),byReceipt=new Map();
 for(const line of data.tables.journal_lines){
  if(indexes.accounts.get(line.account_id)?.kind!=='subaccount')fail('BACKUP_INVALID_ACCOUNTING');
  const sum=byEntry.get(line.entry_id)||{debit:0n,credit:0n,count:0};
  sum.debit+=money(line.debit);sum.credit+=money(line.credit);sum.count++;byEntry.set(line.entry_id,sum);
 }
 for(const entry of data.tables.journal_entries){
  const sums=byEntry.get(entry.id),period=periods.get(entry.exercise_id);
  if(!sums||sums.debit!==sums.credit||!period||entry.entry_date<period.start_date||entry.entry_date>period.end_date)fail('BACKUP_INVALID_ACCOUNTING');
 }
 for(const line of data.tables.trade_invoice_lines){const rows=byInvoice.get(line.invoice_id)||[];rows.push(line);byInvoice.set(line.invoice_id,rows);}
 for(const receipt of data.tables.portfolio_receipts){const rows=byReceipt.get(receipt.invoice_id)||[];rows.push(receipt);byReceipt.set(receipt.invoice_id,rows);}
 for(const invoice of data.tables.trade_invoices){
  const lines=byInvoice.get(invoice.id)||[],receipts=byReceipt.get(invoice.id)||[];
  const sum=(rows,field)=>rows.reduce((total,row)=>total+money(row[field]),0n);
  if(!lines.length||!receipts.length||sum(lines,'base')!==money(invoice.base_total)||sum(lines,'tax_amount')!==money(invoice.tax_total)||sum(receipts,'amount')!==money(invoice.total_amount)||money(invoice.base_total)+money(invoice.tax_total)-money(invoice.withholding_total)!==money(invoice.total_amount))fail('BACKUP_INVALID_ACCOUNTING');
 }
 for(const invoice of data.tables.farm_invoices){
  const lines=data.tables.farm_cost_lines.filter(line=>line.invoice_id===invoice.id),period=periods.get(invoice.exercise_id);
  if(!period||invoice.invoice_date<period.start_date||invoice.invoice_date>period.end_date||!lines.length||lines.reduce((total,line)=>total+money(line.base_amount),0n)!==money(invoice.base_total)||lines.reduce((total,line)=>total+money(line.vat_amount),0n)!==money(invoice.vat_total)||money(invoice.base_total)+money(invoice.vat_total)!==money(invoice.total_amount))fail('BACKUP_INVALID_ACCOUNTING');
  for(const line of lines)if(money(line.base_amount)+money(line.vat_amount)!==money(line.total_amount))fail('BACKUP_INVALID_ACCOUNTING');
 }
 return data;
}
