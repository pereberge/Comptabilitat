<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {useContext} from '../composables/context.js';
import {useAccess} from '../composables/access.js';
import {api} from '../services/accounting.js';
import {salesQuoteApi,salesQuoteError,salesQuoteStatus} from '../services/sales-quotes.js';
import {downloadQuotePdf,printQuote,quoteDeliveryError} from '../services/sales-quote-delivery.js';
import {reportMoney as money,reportDate as date} from '../services/report-format.js';
import SalesDeliveryNoteEditor from '../components/SalesDeliveryNoteEditor.vue';
import InvoiceEmailDialog from '../components/InvoiceEmailDialog.vue';
import DateInput from '../components/DateInput.vue';
const {company,selectedExercise}=useContext(),{can,user}=useAccess();
const rows=ref([]),customers=ref([]),catalog=ref({items:[],units:[]}),active=ref(null),emailQuote=ref(null);
const loading=ref(false),busy=ref(false),error=ref(''),notice=ref(''),from=ref(''),to=ref(''),search=ref(''),status=ref('all'),customer=ref(''),validOnly=ref(false);
let generation=0,loadVersion=0;
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
const editorExercise=computed(()=>selectedExercise.value||{start_date:today(),end_date:today()});
const canWrite=computed(()=>can('accounting_write')),blocked=computed(()=>loading.value||busy.value);
const canEmail=quote=>['confirmed','accepted'].includes(quote.status)&&!quote.expired&&quote.document_date<=today();
const visible=computed(()=>{const query=search.value.trim().toLocaleLowerCase('ca');return rows.value.filter(row=>(status.value==='all'||row.status===status.value)&&(!customer.value||String(row.customer_account_id)===customer.value)&&(!validOnly.value||!row.expired&&row.document_date<=today()&&row.status!=='cancelled')&&(!query||[row.reference,row.customer_name,row.customer_code,row.customer_snapshot?.name,row.customer_snapshot?.tax_id].join(' ').toLocaleLowerCase('ca').includes(query)));});
async function load(){
 const version=generation,ticket=++loadVersion;if(!company.value)return;loading.value=true;error.value='';
 try{
  const query=new URLSearchParams({...(from.value?{from:from.value}:{}),...(to.value?{to:to.value}:{})});
  const [quotes,accounts,articles]=await Promise.all([salesQuoteApi('?'+query),api('/accounts?kind=subaccount'),api('/items')]);
  if(version!==generation||ticket!==loadVersion)return;
  rows.value=quotes;customers.value=accounts.filter(account=>['430','440'].some(prefix=>account.code.startsWith(prefix)));catalog.value=articles;
 }catch(cause){if(version===generation&&ticket===loadVersion)error.value=salesQuoteError(cause);}finally{if(version===generation&&ticket===loadVersion)loading.value=false;}
}
async function open(id){
 if(blocked.value)return;const version=generation;busy.value=true;error.value='';
 try{const quote=await salesQuoteApi('/'+id);if(version===generation)active.value=quote;}catch(cause){if(version===generation)error.value=salesQuoteError(cause);}finally{if(version===generation)busy.value=false;}
}
async function saved(quote){active.value=quote;notice.value=quote.status==='accepted'?'Acceptació del client registrada.':quote.status==='confirmed'?'Pressupost confirmat. Ja pots preparar el PDF i el correu.':quote.status==='cancelled'?'Pressupost cancel·lat. Se’n conserva l’historial.':'Esborrany desat.';await load();}
async function documentAction(quote,action){
 if(blocked.value)return;const version=generation;busy.value=true;error.value='';notice.value='';
 try{
  if(action==='email'){
   const fresh=await salesQuoteApi('/'+quote.id);if(fresh.version!==quote.version)throw {code:'QUOTE_CHANGED'};
   if(!canEmail(fresh))throw {code:'QUOTE_EMAIL_NOT_READY'};
   if(version===generation)emailQuote.value=fresh;
  }else if(action==='pdf'){await downloadQuotePdf(quote);if(version===generation)notice.value='PDF del pressupost descarregat.';}
  else await printQuote(quote);
 }catch(cause){if(version===generation)error.value=quoteDeliveryError(cause);}finally{if(version===generation)busy.value=false;}
}
watch([()=>company.value?.id,()=>user.value?.key],()=>{
 generation++;loadVersion++;rows.value=[];customers.value=[];catalog.value={items:[],units:[]};active.value=null;emailQuote.value=null;loading.value=false;busy.value=false;error.value='';notice.value='';from.value='';to.value='';search.value='';status.value='all';customer.value='';validOnly.value=false;if(company.value)void load();
},{immediate:true});
onBeforeUnmount(()=>{generation++;loadVersion++;});
</script>
<template>
 <div class="page-heading"><div><h1>Pressupostos</h1><p class="muted">{{ company?.name }} · Articles, validesa, document i acceptació del client.</p></div><button class="button primary" :disabled="blocked||!canWrite" @click="active={}">Nou pressupost</button></div>
 <form class="filters quote-filters" @submit.prevent="load"><label>Des de<DateInput v-model="from" name="quotes_from" /></label><label>Fins a<DateInput v-model="to" name="quotes_to" /></label><label>Client<select v-model="customer"><option value="">Tots els clients</option><option v-for="account in customers" :key="account.id" :value="String(account.id)">{{ account.code }} · {{ account.description }}</option></select></label><label>Estat<select v-model="status"><option value="all">Tots</option><option v-for="(label,value) in salesQuoteStatus" :key="value" :value="value">{{ label }}</option></select></label><label>Buscar<input v-model="search" type="search" placeholder="Referència, client o NIF"></label><button class="button" :disabled="blocked">Consultar</button></form>
 <label class="quote-check"><input v-model="validOnly" type="checkbox">Només pressupostos vigents</label>
 <p v-if="error&&!active" class="notice error-notice" role="alert">{{ error }}</p><p v-if="notice" class="success-note" role="status">{{ notice }}</p>
 <p v-if="loading" role="status">Carregant pressupostos…</p>
 <div v-else class="table-wrap panel"><table><thead><tr><th>Referència</th><th>Data</th><th>Vàlid fins al</th><th>Client</th><th>Estat</th><th>Total</th><th>Accions</th></tr></thead><tbody><tr v-for="quote in visible" :key="quote.id"><td>{{ quote.reference }}</td><td>{{ date(quote.document_date) }}</td><td>{{ date(quote.valid_until) }}</td><td>{{ quote.customer_snapshot?.name||quote.customer_name }}<small class="trade-cell-note">{{ quote.customer_code }}</small></td><td>{{ salesQuoteStatus[quote.status] }}<small v-if="quote.expired" class="trade-cell-note">Caducat</small><small v-if="quote.accepted_on" class="trade-cell-note">Acceptat el {{ date(quote.accepted_on) }}</small></td><td>{{ quote.totals?money(quote.totals.total)+' €':'—' }}</td><td><div class="actions"><button class="button" :disabled="blocked" @click="open(quote.id)">Obrir</button><button class="button" :disabled="blocked" @click="documentAction(quote,'pdf')">PDF</button><button class="button" :disabled="blocked" @click="documentAction(quote,'print')">Imprimir</button><button class="button" :disabled="blocked||!canEmail(quote)" @click="documentAction(quote,'email')">Preparar correu</button></div></td></tr><tr v-if="!visible.length"><td colspan="7" class="empty-cell">No hi ha pressupostos amb aquests filtres.</td></tr></tbody></table></div>
 <SalesDeliveryNoteEditor v-if="active" quote-mode :note="active.id?active:null" :catalog="catalog" :customers="customers" :exercise="editorExercise" :can-write="canWrite" :delivery-busy="busy" :delivery-error="error" @close="active=null;error=''" @saved="saved" @articles-changed="load" @pdf="documentAction($event,'pdf')" @print="documentAction($event,'print')" @email="documentAction($event,'email')" />
 <InvoiceEmailDialog v-if="emailQuote" quote-mode :quote="emailQuote" @close="emailQuote=null" />
</template>
<style scoped>
.quote-filters{gap:10px}.quote-filters select{max-width:250px}.quote-check{display:flex;flex-direction:row;align-items:center;gap:8px;margin:12px 0}.quote-check input{min-height:0;width:auto}
</style>
