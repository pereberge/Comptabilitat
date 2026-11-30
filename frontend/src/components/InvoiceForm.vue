<script setup>
import {articleInvoiceBase} from '../../../shared/article-prices.js';
import DateInput from './DateInput.vue';
import { computed,onMounted,ref,watch } from 'vue';
import { useContext } from '../composables/context.js';
import { api } from '../services/accounting.js';
import { documentError } from '../services/invoice-documents.js';
import { calculateInvoice,splitInstallments } from '../../../shared/invoice-money.js';
import { cents } from '../../../shared/money.js';
import { reportMoney as money } from '../services/report-format.js';
import { t,treasuryError } from '../locales/treasury.js';
import FormDialog from './FormDialog.vue';
import PartyProfileFields from './PartyProfileFields.vue';
import {emptyPartyProfile,completeFiscalProfile} from '../../../shared/account-party.js';
import {partyText} from '../locales/parties.js';
import {partyPaymentReceipts,emptyPartyPaymentProfile} from '../../../shared/party-payments.js';
import {partyPaymentText as pay} from '../locales/party-payments.js';
import PartyPaymentSummary from './PartyPaymentSummary.vue';
import {integrationError} from '../services/integrations.js';
import {salesDeliveryApi,salesDeliveryError} from '../services/sales-delivery-notes.js';
import {partyTaxId,partyAccountsByTaxId,partyAccountsByName} from '../../../shared/party-identity.js';
import {invoiceFormIssues} from '../services/invoice-form-validation.js';
import {invoiceOffsetSuggestion} from '../services/invoice-offset-suggestion.js';
import {v as validationText} from '../locales/invoice-validation.js';
import '../assets/invoice-validation.css';
const props=defineProps({direction:String,initialValue:Object,documentId:[String,Number],documentVersion:Number,integrationId:Number,integrationVersion:Number,expenseSuggestion:Object,exercise:Object,salesProposal:Object}),emit=defineEmits(['close','saved']);
const salesReviewed=ref(false),articles=ref([]),articleError=ref('');
const useArticles=computed(()=>props.direction==='issued'&&!props.salesProposal&&!props.documentId&&!props.integrationId);
function selectArticle(line){
 const item=articles.value.find(item=>String(item.id)===String(line.item_id));if(!item)return;
 line.description=item.description.slice(0,200);if(item.tax_rate!=null)line.tax_rate=item.tax_rate;
 try{line.base=articleInvoiceBase(item.sales_price);}catch{line.base='';articleError.value='Revisa el preu de venda de l’article.';}
}
onMounted(async()=>{if(!useArticles.value)return;try{articles.value=(await api('/items')).items;}catch{articleError.value='No s’ha pogut carregar el catàleg d’articles. Pots introduir la línia manualment.';}});
const invoiceVatRates=[{value:'21',label:'21 %'},{value:'10',label:'10 %'},{value:'4',label:'4 %'},{value:'0',label:'Sin IVA (0 %)'}];
const normalizedVatRate=value=>String(Number(String(value).replace(',','.')));
const rememberExpense=ref(true),accountBalances=ref(null);
const {company,selectedExercise}=useContext();
const busy=ref(false),loading=ref(true),error=ref(''),accounts=ref([]),parties=ref([]),partySearch=ref(''),numbering=ref(null),numberLoading=ref(false);
const logoFailed=ref(false);
const autoReference=ref(props.direction==='issued'&&!props.documentId&&!props.initialValue?.reference);
const now=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date()),period=props.exercise||selectedExercise.value;
const initial=now>=period.start_date&&now<=period.end_date?now:period.start_date;
function addDays(value,days){const day=new Date(value+'T00:00:00Z');if(!Number.isFinite(day.getTime()))return value;day.setUTCDate(day.getUTCDate()+days);return day.toISOString().slice(0,10);}
const form=ref({exercise_id:period.id,direction:props.direction,reference:'',invoice_date:initial,posting_date:initial,party:{name:'',tax_id:'',address:'',email:''},party_account_id:'',party_parent:props.direction==='issued'?'4300':'4000',offset_account_id:'',vat_account_id:'',withholding_account_id:'',withholding_rate:'0',payment_method:company.value.payment_method || 'transfer',notes:'',lines:[{description:'',base:'',tax_rate:'21'}],receipts:[{due_date:addDays(initial,30),amount:'0.00'}],request_id:crypto.randomUUID()});
watch(form,()=>{salesReviewed.value=false;},{deep:true});
if(props.initialValue)form.value=JSON.parse(JSON.stringify(props.initialValue));
form.value.party={...emptyPartyProfile(),...form.value.party};
form.value.automatic_receipts=props.initialValue?.automatic_receipts??!props.documentId;
const schedule=ref({count:form.value.receipts.length,first:form.value.receipts[0]?.due_date||addDays(initial,30),months:1});
const calculationState=computed(()=>{try{return {totals:calculateInvoice(form.value.lines,form.value.withholding_rate)};}catch(cause){return {totals:null,error:treasuryError(cause)};}});
const calculation=computed(()=>calculationState.value.totals);
const scheduleValid=computed(()=>{try{return !!calculation.value&&form.value.receipts.length>0&&form.value.receipts.every(row=>cents(row.amount)>0n&&row.due_date>=form.value.invoice_date)&&form.value.receipts.reduce((sum,row)=>sum+cents(row.amount),0n)===cents(calculation.value.total_amount);}catch{return false;}});
const partyAccounts=computed(()=>accounts.value.filter(row=>(props.direction==='issued'?['430','440']:['400','410']).some(prefix=>row.code.startsWith(prefix))));
watch([()=>form.value.party.tax_id,()=>form.value.party.name,parties,partyAccounts],()=>{if(form.value.party_account_id)return;const matches=partyAccountsByTaxId(parties.value,props.direction,form.value.party.tax_id).filter(accountId=>partyAccounts.value.some(account=>Number(account.id)===accountId));if(matches.length===1)form.value.party_account_id=matches[0];else if(!matches.length){const named=partyAccountsByName(partyAccounts.value,parties.value,props.direction,form.value.party.name,form.value.party.tax_id);if(named.length===1)form.value.party_account_id=named[0].id;}},{immediate:true});
const normalizeSearch=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').replaceAll('.','');
const selectedPartyAccount=computed(()=>partyAccounts.value.find(row=>String(row.id)===String(form.value.party_account_id)));
const automaticSchedule=computed(()=>{if(!calculation.value)return {rows:[],error:''};try{return {rows:partyPaymentReceipts(calculation.value.total_amount,form.value.invoice_date,selectedPartyAccount.value?.payment_profile),error:''};}catch(cause){return {rows:[],error:treasuryError(cause)};}});
watch([()=>form.value.automatic_receipts,automaticSchedule],([automatic,result],previous)=>{if(automatic){form.value.receipts=result.rows;form.value.payment_profile={...emptyPartyPaymentProfile(),...selectedPartyAccount.value?.payment_profile};}else if(previous?.[0]){schedule.value.count=form.value.receipts.length||1;schedule.value.first=form.value.receipts[0]?.due_date||addDays(form.value.invoice_date,30);schedule.value.months=selectedPartyAccount.value?.payment_profile?.interval_months||1;}}, {immediate:true});
const filteredPartyAccounts=computed(()=>{const terms=normalizeSearch(partySearch.value).trim().split(/\s+/).filter(Boolean);return partyAccounts.value.filter(account=>{const known=parties.value.filter(row=>String(row.account_id)===String(account.id)&&row.direction===props.direction);const value=normalizeSearch([account.code,account.description,...known.flatMap(row=>[row.name,row.tax_id])].join(' '));return terms.every(term=>value.includes(term));});});
const selectedOutsideSearch=computed(()=>selectedPartyAccount.value&&!filteredPartyAccounts.value.some(row=>row.id===selectedPartyAccount.value.id));
const offsetTouched=ref(false),suggestedOffset=ref(null);
watch([()=>form.value.party_account_id,accounts,parties],()=>{
 if(offsetTouched.value||props.integrationId)return;
 if(form.value.offset_account_id&&String(form.value.offset_account_id)!==String(suggestedOffset.value?.account.id))return;
 suggestedOffset.value=invoiceOffsetSuggestion(accounts.value,parties.value,props.direction,form.value.party_account_id);
 form.value.offset_account_id=suggestedOffset.value?.account.id||'';
},{immediate:true});
function selectSearchParty(account){form.value.party_account_id=account.id;chooseParty();}
const formElement=ref(null),validationId='invoice-editor-'+crypto.randomUUID();
const validationIssues=computed(()=>props.documentId?invoiceFormIssues(form.value,{exercise:period,accounts:accounts.value,parties:parties.value,requirePostingAccounts:true,automaticError:form.value.automatic_receipts?automaticSchedule.value.error:''}):[]);
const fieldIssues=computed(()=>Object.fromEntries(validationIssues.value.map(issue=>[issue.field,issue])));
const partyErrors=computed(()=>Object.fromEntries(Object.entries(fieldIssues.value).filter(([field])=>field.startsWith('party_')&&field!=='party_account_id').map(([field,issue])=>[field.slice(6),issue.message])));
const errorId=field=>validationId+'-'+field;
const fieldError=field=>fieldIssues.value[field]?.message||'';
function validationAttrs(field){const issue=fieldIssues.value[field]||(field.startsWith('due_amount_')?fieldIssues.value.receipt_total:null);return {'aria-invalid':issue?'true':undefined,'aria-describedby':issue?(field.startsWith('party_')&&field!=='party_account_id'?undefined:errorId(issue.field)):undefined};}
function focusIssue(issue){const control=formElement.value?.elements.namedItem(issue.target);if(!control?.focus)return;for(let parent=control.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;control.focus({preventScroll:true});control.scrollIntoView({block:'center',behavior:'smooth'});}
function accountBalanceLabel(account){
 const row=accountBalances.value?.get(String(account.id));
 if(!row)return 'Saldo no disponible';
 const creditor=row.creditor!=='0.00';
 return 'Saldo: '+money(creditor?row.creditor:row.debtor)+' \u20ac'+(creditor?' H':row.debtor!=='0.00'?' D':'');
}
function matching(prefixes){return accounts.value.filter(row=>prefixes.some(prefix=>row.code.startsWith(prefix)));}
watch(()=>calculation.value?.total_amount,total=>{if(total&&!form.value.automatic_receipts&&form.value.receipts.length===1)form.value.receipts[0].amount=total;});
watch(()=>form.value.invoice_date,(value,old)=>{if(form.value.posting_date===old)form.value.posting_date=value;if(!form.value.automatic_receipts){schedule.value.first=addDays(value,30);if(form.value.receipts.length===1)form.value.receipts[0].due_date=schedule.value.first;}});
function applyNumber(data){numbering.value=data;if(data.automatic_available&&autoReference.value)form.value.reference=data.reference;else if(!data.automatic_available)autoReference.value=false;}
async function nextNumber(){if(numberLoading.value||busy.value)return;numberLoading.value=true;try{const data=await api('/invoices/next-reference?exercise_id='+period.id);autoReference.value=true;applyNumber(data);}catch(cause){autoReference.value=false;error.value=treasuryError(cause);}finally{numberLoading.value=false;}}
onMounted(async()=>{const results=await Promise.allSettled([api('/accounts?kind=subaccount'),api('/invoices/parties'),autoReference.value?api('/invoices/next-reference?exercise_id='+period.id):Promise.resolve(null),api('/accounting/trial-balance?'+new URLSearchParams({exercise_id:String(period.id),from:period.start_date,to:period.end_date,mode:'accumulated',level:'subaccount',show_empty:'true',exclude_annual:'true'}))]);for(const [index,result]of results.entries()){if(result.status==='rejected'){error.value=treasuryError(result.reason);if(index===2)autoReference.value=false;}else if(index===0)accounts.value=result.value;else if(index===1)parties.value=result.value;else if(index===2&&result.value)applyNumber(result.value);else if(index===3)accountBalances.value=new Map(result.value.rows.map(row=>[String(row.id),row]));}if(selectedPartyAccount.value?.party_profile)form.value.party=completeFiscalProfile(form.value.party,selectedPartyAccount.value.party_profile);loading.value=false;});
function chooseParty(){partySearch.value='';const candidates=parties.value.filter(row=>String(row.account_id)===String(form.value.party_account_id)&&row.direction===props.direction),taxId=partyTaxId(form.value.party.tax_id),known=candidates.find(row=>taxId&&partyTaxId(row.tax_id)===taxId)||candidates[0],account=partyAccounts.value.find(row=>String(row.id)===String(form.value.party_account_id));form.value.party={...emptyPartyProfile(),name:account?.description||'',...Object.fromEntries(Object.keys(emptyPartyProfile()).filter(key=>known&&Object.hasOwn(known,key)).map(key=>[key,known[key]])),...account?.party_profile};form.value.payment_method=account?.payment_profile?.payment_method||company.value.payment_method||'transfer';form.value.automatic_receipts=true;}
function distribute(){try{if(!calculation.value)throw {code:'INVALID_INVOICE_AMOUNT'};form.value.receipts=splitInstallments(calculation.value.total_amount,Number(schedule.value.count),schedule.value.first,Number(schedule.value.months));error.value='';}catch(cause){error.value=treasuryError(cause);}}
function addReceipt(){const last=form.value.receipts.at(-1);form.value.receipts.push({due_date:last?addDays(last.due_date,30):schedule.value.first,amount:'0.00'});}
async function save(){
 if(busy.value||numberLoading.value||loading.value)return;error.value='';
 if(props.salesProposal&&!salesReviewed.value){error.value=salesDeliveryError({code:'SALES_INVOICE_REVIEW_REQUIRED'});return;}
 if(validationIssues.value.length){focusIssue(validationIssues.value[0]);return;}if(!scheduleValid.value){error.value=t.scheduleMismatch;return;}
 busy.value=true;
 try{
  let result;
  if(props.salesProposal)result=await salesDeliveryApi('/invoice-post',{method:'POST',body:{...props.salesProposal.selection,proposal_hash:props.salesProposal.proposal_hash,reviewed:salesReviewed.value,request_id:form.value.request_id,form:{...form.value,auto_reference:autoReference.value}}});
  else if(props.integrationId)result=await api('/integration-invoices/'+props.integrationId+'/post',{method:'POST',body:{version:props.integrationVersion,form:form.value,remember_expense:rememberExpense.value}});
  else if(props.documentId)result=await api('/invoice-documents/'+props.documentId,{method:'PATCH',body:{version:props.documentVersion,form:form.value}});
  else result=await api('/invoices',{method:'POST',body:{...form.value,...(props.direction==='issued'?{auto_reference:autoReference.value}:{})}});
  emit('saved',result);
 }catch(cause){error.value=props.salesProposal?salesDeliveryError(cause):props.integrationId?integrationError(cause):props.documentId?documentError(cause):treasuryError(cause);}finally{busy.value=false;}
}
</script>
<template>
 <FormDialog class="invoice-form-dialog invoice-compact-dialog" :title="salesProposal?'Revisar factura dels albarans de venda':integrationId?'Contabilizar factura recibida de Gestió':documentId?'Editar propuesta':direction==='issued'?t.newIssued:t.newReceived" :busy="busy" @close="emit('close')">
  <p v-if="salesProposal" class="notice">Albarans: {{ salesProposal.notes.map(note=>note.reference).join(', ') }}. Es conservaran els vincles amb els originals. Revisa el client, els comptes i els venciments abans de comptabilitzar.</p>
  <p v-if="loading" role="status">{{ t.loading }}</p><p v-if="error" class="notice error-notice" role="alert">{{ error }}</p>
  <form v-if="!loading" ref="formElement" @submit.prevent="save"><section v-if="validationIssues.length" class="invoice-validation-summary" role="status" aria-live="polite"><strong>{{ validationText.title }}</strong><ul><li v-for="issue in validationIssues" :key="issue.field"><button type="button" @click="focusIssue(issue)">{{ issue.label }}: {{ issue.message }}</button></li></ul></section><fieldset :disabled="busy">
   <section class="trade-form-section"><div class="invoice-company-heading"><img v-if="direction==='issued'&&company.logo_url&&!logoFailed" class="invoice-form-logo" :src="company.logo_url" :alt="'Anagrama de '+company.name" @error="logoFailed=true"><h3>{{ t.invoices }} · {{ company.name }} · {{ period.name }}</h3></div><div class="form-grid">
    <div class="invoice-reference-field"><label>{{ t.reference }}<input v-model="form.reference" name="invoice_reference" maxlength="60" :disabled="numberLoading" required autofocus @input="autoReference=false" v-bind="validationAttrs('invoice_reference')"><small v-if="fieldError('invoice_reference')" :id="errorId('invoice_reference')" class="invoice-field-error">{{ fieldError('invoice_reference') }}</small></label><template v-if="direction==='issued'&&!documentId"><small class="muted">{{ autoReference?t.autoReferenceHelp:t.manualReferenceHelp }}</small><small v-if="numbering?.previous" class="trade-cell-note">{{ t.lastReference }}: {{ numbering.previous.reference }} · {{ numbering.previous.source==='invoice'?t.invoiceSource:t.journalSource }}</small><small v-else-if="numbering" class="trade-cell-note">{{ t.firstReference }}</small><button type="button" class="button invoice-next-reference" :disabled="busy||numberLoading" @click="nextNumber">{{ numberLoading?t.numberingLoading:t.autoReference }}</button></template></div><label>{{ t.paymentMethod }}<select v-model="form.payment_method" name="payment_method" v-bind="validationAttrs('payment_method')"><option v-for="(label,key) in t.methods" :key="key" :value="key">{{ label }}</option></select><small v-if="fieldError('payment_method')" :id="errorId('payment_method')" class="invoice-field-error">{{ fieldError('payment_method') }}</small></label>
    <label>{{ t.invoiceDate }}<DateInput v-model="form.invoice_date" name="invoice_date" min="1000-01-01" :max="form.posting_date" required v-bind="validationAttrs('invoice_date')" /><small v-if="fieldError('invoice_date')" :id="errorId('invoice_date')" class="invoice-field-error">{{ fieldError('invoice_date') }}</small></label><label>{{ t.postingDate }}<DateInput v-model="form.posting_date" name="posting_date" :min="period.start_date" :max="period.end_date" required v-bind="validationAttrs('posting_date')" /><small v-if="fieldError('posting_date')" :id="errorId('posting_date')" class="invoice-field-error">{{ fieldError('posting_date') }}</small></label>
   </div><p v-for="warning in numbering?.warnings||[]" :key="warning" class="notice">{{ warning }}</p></section>
   <section class="trade-form-section"><h3>{{ t.party }}</h3><p class="muted">{{ t.partyHelp }}</p><label>{{ t.partyAccountSearch }}<input v-model="partySearch" name="party_account_search" :disabled="!!salesProposal" type="search" maxlength="200" :placeholder="t.partyAccountSearchHint" autocomplete="off" @keydown.enter.prevent></label><label>{{ t.partyAccount }}<select v-model="form.party_account_id" :disabled="!!salesProposal" name="party_account_id" @change="chooseParty" v-bind="validationAttrs('party_account_id')"><option value="">{{ t.newParty }}</option><option v-if="selectedOutsideSearch" :value="selectedPartyAccount.id">{{ selectedPartyAccount.code }} · {{ selectedPartyAccount.description }} · {{ t.selectedAccount }}</option><option v-for="account in filteredPartyAccounts" :key="account.id" :value="account.id">{{ account.code }} · {{ account.description }}</option></select><small v-if="fieldError('party_account_id')" :id="errorId('party_account_id')" class="invoice-field-error">{{ fieldError('party_account_id') }}</small></label><p v-if="partySearch" class="muted" role="status">{{ filteredPartyAccounts.length?filteredPartyAccounts.length+' '+t.matchingAccounts:t.noPartyAccounts }}</p>
    <div v-if="partySearch.trim()&&filteredPartyAccounts.length" class="invoice-party-results" role="group" :aria-label="t.partyAccountSearch"><button v-for="account in filteredPartyAccounts.slice(0,10)" :key="account.id" type="button" class="button" :disabled="!!salesProposal" @click="selectSearchParty(account)">{{ account.description }} · {{ account.code }}</button><small v-if="filteredPartyAccounts.length>10" class="muted">{{ t.refinePartySearch }}</small></div>
    <p v-if="suggestedOffset&&!offsetTouched" class="notice" role="status">{{ t.previousInvoiceAccount }} {{ suggestedOffset.account.code }} · {{ suggestedOffset.account.description }}<template v-if="suggestedOffset.reference"> · {{ suggestedOffset.reference }}</template>. {{ t.previousInvoiceAccountHelp }}</p>
    <p v-if="selectedPartyAccount?.party_profile" class="muted">{{ partyText.invoiceHelp }}</p><PartyProfileFields v-model="form.party" :errors="partyErrors" />
    <label v-if="!form.party_account_id">{{ t.partyParent }}<select v-model="form.party_parent" name="party_parent"><template v-if="direction==='issued'"><option value="4300">4300 · {{ t.customer }}</option><option value="4400">4400 · {{ t.debtor }}</option></template><template v-else><option value="4000">4000 · {{ t.supplier }}</option><option value="4100">4100 · {{ t.creditor }}</option></template></select></label>
   </section>
   <section class="trade-form-section"><h3>{{ t.items }}</h3><p v-if="articleError" class="notice" role="status">{{ articleError }}</p><div class="table-wrap"><table class="invoice-lines-form"><thead><tr><th>{{ t.concept }}</th><th>{{ t.base }}</th><th>{{ t.vatRate }}</th><th>{{ t.remove }}</th></tr></thead><tbody><tr v-for="(line,index) in form.lines" :key="index"><td><select v-if="useArticles" v-model="line.item_id" :aria-label="'Article '+(index+1)" :name="'line_article_'+index" @change="selectArticle(line)"><option :value="undefined">Concepte lliure</option><option v-for="item in articles.filter(item=>item.active)" :key="item.id" :value="item.id">{{ item.code }} &middot; {{ item.description }}</option></select><input v-model="line.description" :readonly="!!salesProposal" :name="'line_description_'+index" :aria-label="t.concept+' '+(index+1)" maxlength="200" required v-bind="validationAttrs('line_description_'+index)"><small v-if="fieldError('line_description_'+index)" :id="errorId('line_description_'+index)" class="invoice-field-error">{{ fieldError('line_description_'+index) }}</small></td><td><input v-model="line.base" :readonly="!!salesProposal" :name="'line_base_'+index" :aria-label="t.base+' '+(index+1)" inputmode="decimal" required v-bind="validationAttrs('line_base_'+index)"><small v-if="fieldError('line_base_'+index)" :id="errorId('line_base_'+index)" class="invoice-field-error">{{ fieldError('line_base_'+index) }}</small></td><td><select :value="normalizedVatRate(line.tax_rate)" :disabled="!!salesProposal" @change="line.tax_rate=$event.target.value" :name="'line_tax_'+index" :aria-label="t.vatRate+' '+(index+1)" required v-bind="validationAttrs('line_tax_'+index)"><option v-for="rate in invoiceVatRates" :key="rate.value" :value="rate.value">{{ rate.label }}</option><option v-if="!invoiceVatRates.some(rate=>rate.value===normalizedVatRate(line.tax_rate))" :value="normalizedVatRate(line.tax_rate)">{{ line.tax_rate }} %</option></select><small v-if="fieldError('line_tax_'+index)" :id="errorId('line_tax_'+index)" class="invoice-field-error">{{ fieldError('line_tax_'+index) }}</small></td><td><button v-if="!salesProposal&&form.lines.length>1" type="button" class="button" @click="form.lines.splice(index,1)">{{ t.remove }}</button></td></tr></tbody></table></div><button type="button" class="button" v-if="!salesProposal" name="add_invoice_line" :disabled="form.lines.length>=40" @click="form.lines.push({description:'',base:'',tax_rate:'21'})">{{ t.addLine }}</button>
    <label class="retention-field">{{ t.withholdingRate }}<input v-model="form.withholding_rate" name="withholding_rate" inputmode="decimal" required v-bind="validationAttrs('withholding_rate')"><small v-if="fieldError('withholding_rate')" :id="errorId('withholding_rate')" class="invoice-field-error">{{ fieldError('withholding_rate') }}</small></label>
    <div v-if="calculation" class="trade-totals" aria-live="polite"><span v-for="[key,label] in [['base_total',t.base],['tax_total',t.vat],['withholding_total',t.withholding],['total_amount',t.total]]" :key="key">{{ label }}<strong>{{ money(calculation[key]) }} €</strong></span></div><p v-else-if="form.lines.some(line=>line.base)" class="notice error-notice" role="alert">{{ calculationState.error }}</p>
    <p v-if="integrationId && !form.offset_account_id" class="notice">Selecciona la cuenta de gasto antes de contabilizar. Al seleccionarla, puedes recordarla para las próximas facturas de este proveedor.</p><details class="trade-account-settings" :open="!!(documentId||integrationId)"><summary>{{ t.accounting }}</summary><div class="form-grid"><label>{{ t.offset }}<select v-model="form.offset_account_id" name="offset_account_id" @change="offsetTouched=true" :required="!!(documentId||integrationId)" v-bind="validationAttrs('offset_account_id')"><option value="">{{ (documentId||integrationId)?'Selecciona la cuenta de gasto o ingreso':t.automatic+' · '+(direction==='issued'?'7000':'6000') }}</option><option v-for="account in matching(direction==='issued'?['7']:['6','2'])" :key="account.id" :value="account.id">{{ account.code }} · {{ account.description }} · {{ accountBalanceLabel(account) }}</option></select><small v-if="fieldError('offset_account_id')" :id="errorId('offset_account_id')" class="invoice-field-error">{{ fieldError('offset_account_id') }}</small><small>Saldo del ejercicio sin apertura, regularización ni cierre. D: deudor; H: acreedor.</small></label><label>{{ t.vatAccount }}<select v-model="form.vat_account_id" name="vat_account_id" :required="!!documentId&&!!calculation&&calculation.tax_total!=='0.00'" v-bind="validationAttrs('vat_account_id')"><option value="">{{ documentId&&calculation&&calculation.tax_total!=='0.00'?validationText.chooseVat:t.automatic+' · '+(direction==='issued'?'4770':'4720') }}</option><option v-for="account in matching(direction==='issued'?['477']:['472'])" :key="account.id" :value="account.id">{{ account.code }} · {{ account.description }}</option></select><small v-if="fieldError('vat_account_id')" :id="errorId('vat_account_id')" class="invoice-field-error">{{ fieldError('vat_account_id') }}</small></label><label>{{ t.withholdingAccount }}<select v-model="form.withholding_account_id" name="withholding_account_id" :required="!!documentId&&!!calculation&&calculation.withholding_total!=='0.00'" v-bind="validationAttrs('withholding_account_id')"><option value="">{{ documentId&&calculation&&calculation.withholding_total!=='0.00'?validationText.chooseWithholding:t.automatic+' · '+(direction==='issued'?'4730':'4751') }}</option><option v-for="account in matching(direction==='issued'?['473']:['4751'])" :key="account.id" :value="account.id">{{ account.code }} · {{ account.description }}</option></select><small v-if="fieldError('withholding_account_id')" :id="errorId('withholding_account_id')" class="invoice-field-error">{{ fieldError('withholding_account_id') }}</small></label></div><p v-if="integrationId&&expenseSuggestion" class="muted">Cuenta recordada para este proveedor: {{ expenseSuggestion.code }} · {{ expenseSuggestion.description }}. Puedes cambiarla para esta factura.</p><label v-if="integrationId" class="expense-memory-choice"><input v-model="rememberExpense" type="checkbox"> Recordar esta cuenta para las próximas facturas de este proveedor</label></details>
   </section>
   <section class="trade-form-section"><h3>{{ t.receipts }}</h3><label class="automatic-receipts"><input v-model="form.automatic_receipts" name="automatic_receipts" type="checkbox">{{ pay.automatic }}</label><p class="muted">{{ pay.automaticHelp }}</p><PartyPaymentSummary v-if="form.automatic_receipts" :profile="selectedPartyAccount?.payment_profile" /><p v-if="form.automatic_receipts&&automaticSchedule.error" class="notice error-notice" role="alert">{{ automaticSchedule.error }}</p><template v-if="!form.automatic_receipts"><p class="muted">{{ t.scheduleHelp }}</p><div class="receipt-distribution"><label>{{ t.numberReceipts }}<input v-model="schedule.count" name="receipt_count" type="number" min="1" max="60"></label><label>{{ t.firstDue }}<DateInput v-model="schedule.first" name="first_due" :min="form.invoice_date" max="9999-12-31" /></label><label>{{ t.every }}<select v-model="schedule.months"><option v-for="value in [1,2,3,6,12]" :key="value" :value="value">{{ value }}</option></select></label><button type="button" class="button" :disabled="!calculation" @click="distribute">{{ t.distribute }}</button></div></template>
    <p v-if="fieldError('invoice_receipts')" :id="errorId('invoice_receipts')" class="invoice-field-error">{{ fieldError('invoice_receipts') }}</p><div class="table-wrap"><table class="invoice-receipts-form"><thead><tr><th>{{ t.receipt }}</th><th>{{ t.dueDate }}</th><th>{{ t.amount }}</th><th v-if="!form.automatic_receipts">{{ t.remove }}</th></tr></thead><tbody><tr v-for="(row,index) in form.receipts" :key="index"><td>{{ index+1 }}</td><td><DateInput v-model="row.due_date" :readonly="form.automatic_receipts" :name="'due_date_'+index" :aria-label="t.dueDate+' '+(index+1)" :min="form.invoice_date" max="9999-12-31" required v-bind="validationAttrs('due_date_'+index)" /><small v-if="fieldError('due_date_'+index)" :id="errorId('due_date_'+index)" class="invoice-field-error">{{ fieldError('due_date_'+index) }}</small></td><td><input v-model="row.amount" :readonly="form.automatic_receipts" :name="'due_amount_'+index" :aria-label="t.amount+' '+(index+1)" inputmode="decimal" required v-bind="validationAttrs('due_amount_'+index)"><small v-if="fieldError('due_amount_'+index)" :id="errorId('due_amount_'+index)" class="invoice-field-error">{{ fieldError('due_amount_'+index) }}</small></td><td v-if="!form.automatic_receipts"><button v-if="form.receipts.length>1" type="button" class="button" @click="form.receipts.splice(index,1)">{{ t.remove }}</button></td></tr></tbody></table></div>
    <button v-if="!form.automatic_receipts" type="button" class="button" name="add_invoice_receipt" :disabled="form.receipts.length>=60" @click="addReceipt">{{ t.addReceipt }}</button><p v-if="fieldError('receipt_total')" :id="errorId('receipt_total')" class="notice error-notice" role="status">{{ fieldError('receipt_total') }}</p><p v-else-if="calculation&&!scheduleValid" class="notice error-notice" role="status">{{ t.scheduleMismatch }}</p>
   </section><label>{{ t.notes }}<textarea v-model="form.notes" name="invoice_notes" maxlength="1000" rows="3" v-bind="validationAttrs('invoice_notes')"></textarea><small v-if="fieldError('invoice_notes')" :id="errorId('invoice_notes')" class="invoice-field-error">{{ fieldError('invoice_notes') }}</small></label>
  </fieldset><label v-if="salesProposal" class="automatic-receipts invoice-review-confirm"><input v-model="salesReviewed" name="sales_invoice_reviewed" type="checkbox" :disabled="busy">He revisat els albarans, la factura, els comptes i els venciments.</label><div class="actions trade-form-actions"><button class="button primary" :disabled="busy||numberLoading||!calculation||!scheduleValid||validationIssues.length>0||((documentId||integrationId)&&!form.offset_account_id)||(!!salesProposal&&!salesReviewed)">{{ salesProposal?'Comptabilitzar factura dels albarans':documentId?'Guardar propuesta':t.saveInvoice }}</button><button type="button" class="button" :disabled="busy" @click="emit('close')">{{ t.cancel }}</button></div></form>
 </FormDialog>
</template>
<style scoped>.invoice-party-results{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.invoice-party-results small{flex-basis:100%}.automatic-receipts{display:flex;flex-direction:row;align-items:flex-start;gap:10px;margin:14px 0}.automatic-receipts input{width:auto;min-height:0;margin-top:3px;flex-shrink:0}</style>
<style>
.form-dialog.invoice-compact-dialog{width:min(1320px,97vw);max-height:96dvh;padding:14px;font-size:12px}
.invoice-compact-dialog .dialog-heading{gap:12px;margin-bottom:10px}
.invoice-compact-dialog .dialog-heading h2{font-size:18px}
.invoice-compact-dialog fieldset{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;gap:10px 16px}
.invoice-compact-dialog fieldset>.trade-form-section:first-of-type{grid-column:1/-1}
.invoice-compact-dialog fieldset>.trade-form-section:nth-of-type(2){grid-column:1;grid-row:2/span 2}
.invoice-compact-dialog fieldset>.trade-form-section:nth-of-type(3){grid-column:2;grid-row:2}
.invoice-compact-dialog fieldset>.trade-form-section:nth-of-type(4){grid-column:2;grid-row:3}
.invoice-compact-dialog fieldset>label{grid-column:1/-1}
.invoice-compact-dialog .trade-form-section{min-width:0;padding:6px 0;margin-bottom:0}
.invoice-compact-dialog .trade-form-section h3{font-size:14px;margin-bottom:6px}
.invoice-compact-dialog .trade-form-section>.muted{margin-bottom:6px}
.invoice-compact-dialog .invoice-company-heading{gap:10px;margin-bottom:6px}
.invoice-compact-dialog .invoice-company-heading h3{margin-bottom:0}
.invoice-compact-dialog .invoice-form-logo{width:110px;height:42px}
.invoice-compact-dialog .form-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 10px}
.invoice-compact-dialog .trade-form-section:first-of-type>.form-grid{grid-template-columns:repeat(4,minmax(0,1fr))}
.invoice-compact-dialog .party-profile-grid{margin:6px 0}
.invoice-compact-dialog label{gap:3px;margin-bottom:6px;font-size:11px}
.invoice-compact-dialog input,.invoice-compact-dialog select,.invoice-compact-dialog textarea{min-height:30px;padding:4px 7px;font-size:12px}
.invoice-compact-dialog textarea{height:44px;min-height:44px}
.invoice-compact-dialog .button{min-height:29px;padding:5px 9px;font-size:11px}
.invoice-compact-dialog .muted,.invoice-compact-dialog small{font-size:11px;line-height:1.35}
.invoice-compact-dialog .invoice-next-reference{margin-top:4px}
.invoice-compact-dialog .invoice-party-results{gap:5px;margin:5px 0}
.invoice-compact-dialog .table-wrap{margin:6px 0}
.invoice-compact-dialog .invoice-lines-form,.invoice-compact-dialog .invoice-receipts-form{min-width:0;table-layout:fixed}
.invoice-compact-dialog td,.invoice-compact-dialog th{padding:4px 5px;font-size:11px}
.invoice-compact-dialog th{white-space:normal}
.invoice-compact-dialog .retention-field{max-width:125px;margin-top:6px}
.invoice-compact-dialog .trade-totals{gap:8px;margin:8px 0;padding:8px;font-size:11px}
.invoice-compact-dialog .trade-totals strong{font-size:15px;margin-top:2px}
.invoice-compact-dialog .trade-account-settings{margin-top:6px}
.invoice-compact-dialog .trade-account-settings summary{margin-bottom:6px;font-size:12px}
.invoice-compact-dialog .automatic-receipts{gap:7px;margin:6px 0}
.invoice-compact-dialog input[type=checkbox]{width:auto;min-height:0;padding:0}
.invoice-compact-dialog .receipt-distribution{gap:8px;margin:6px 0}
.invoice-compact-dialog .trade-form-actions{bottom:-14px;gap:8px;padding:8px 0}
.invoice-compact-dialog .notice{margin:6px 0;padding:8px;font-size:12px}
.invoice-compact-dialog .invoice-field-error{margin-top:3px}
@media(max-width:960px){.invoice-compact-dialog fieldset{grid-template-columns:minmax(0,1fr)}.invoice-compact-dialog fieldset>.trade-form-section:nth-of-type(n){grid-column:1;grid-row:auto}.invoice-compact-dialog .form-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.invoice-compact-dialog .trade-form-section:first-of-type>.form-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:600px){.form-dialog.invoice-compact-dialog{padding:10px}.invoice-compact-dialog input,.invoice-compact-dialog select,.invoice-compact-dialog textarea{font-size:16px;min-height:34px}.invoice-compact-dialog .form-grid{grid-template-columns:minmax(0,1fr)}.invoice-compact-dialog .invoice-lines-form{min-width:480px}.invoice-compact-dialog .invoice-receipts-form{min-width:380px}.invoice-compact-dialog .trade-form-actions{bottom:-10px}}
</style>
