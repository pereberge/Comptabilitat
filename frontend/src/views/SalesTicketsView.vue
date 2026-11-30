<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {useRouter} from 'vue-router';
import {useContext} from '../composables/context.js';
import {useAccess} from '../composables/access.js';
import {api} from '../services/accounting.js';
import {salesTicketApi,salesTicketError} from '../services/sales-tickets.js';
import {salesDeliveryStatus} from '../services/sales-delivery-notes.js';
import {companyHasTickets} from '../../../shared/company-sales-features.js';
import {purchaseTotals} from '../../../shared/purchases.js';
import {reportMoney as money,reportDate as date} from '../services/report-format.js';
import SalesDeliveryNoteEditor from '../components/SalesDeliveryNoteEditor.vue';
import FormDialog from '../components/FormDialog.vue';
import DateInput from '../components/DateInput.vue';
const {company,selectedId,selectedExercise}=useContext(),{can,user}=useAccess(),router=useRouter();
const rows=ref([]),customers=ref([]),catalog=ref({items:[],units:[]}),selected=ref([]),active=ref(null),group=ref(null);
const loading=ref(false),busy=ref(false),error=ref(''),notice=ref(''),from=ref(''),to=ref(''),search=ref(''),status=ref('all'),customer=ref(''),pendingOnly=ref(false);
const reference=ref(''),documentDate=ref(''),reviewed=ref(false);let generation=0,loadVersion=0,requestKey='';
const canWrite=computed(()=>can('accounting_write')&&companyHasTickets(company.value)),blocked=computed(()=>loading.value||busy.value);
const eligible=row=>row.status==='confirmed'&&!row.note_id;
const chosen=computed(()=>rows.value.filter(row=>selected.value.includes(row.id))),chosenCustomer=computed(()=>chosen.value[0]?.customer_account_id);
const visible=computed(()=>{const query=search.value.trim().toLocaleLowerCase('ca');return rows.value.filter(row=>(status.value==='all'||row.status===status.value)&&(!customer.value||String(row.customer_account_id)===customer.value)&&(!pendingOnly.value||eligible(row))&&(!query||[row.reference,row.customer_code,row.customer_name].join(' ').toLocaleLowerCase('ca').includes(query)));});
const groupLines=computed(()=>group.value?.flatMap(ticket=>ticket.lines)||[]);
const latestDate=computed(()=>group.value?.reduce((latest,ticket)=>ticket.document_date>latest?ticket.document_date:latest,'')||'');
const totals=computed(()=>{try{return group.value?purchaseTotals(groupLines.value):null;}catch{return null;}});
const validGroup=computed(()=>!!group.value&&groupLines.value.length<=100&&!!totals.value&&!totals.value.unpriced&&!!reference.value.trim()&&!!documentDate.value&&documentDate.value>=latestDate.value&&reviewed.value);
async function load(){
 const version=generation,ticket=++loadVersion;if(!company.value||!selectedExercise.value)return;loading.value=true;error.value='';
 try{
  const query=new URLSearchParams({...(from.value?{from:from.value}:{}),...(to.value?{to:to.value}:{})});
  const [records,accounts,articles]=await Promise.all([salesTicketApi('?'+query),api('/accounts?kind=subaccount'),api('/items')]);
  if(version!==generation||ticket!==loadVersion)return;
  rows.value=records;customers.value=accounts.filter(account=>['430','440'].some(prefix=>account.code.startsWith(prefix)));catalog.value=articles;
  selected.value=selected.value.filter(id=>records.some(row=>row.id===id&&eligible(row)));
 }catch(cause){if(version===generation&&ticket===loadVersion)error.value=salesTicketError(cause);}finally{if(version===generation&&ticket===loadVersion)loading.value=false;}
}
async function open(id){
 if(blocked.value)return;const version=generation;busy.value=true;error.value='';
 try{const ticket=await salesTicketApi('/'+id);if(version===generation)active.value=ticket;}catch(cause){if(version===generation)error.value=salesTicketError(cause);}finally{if(version===generation)busy.value=false;}
}
async function saved(ticket){active.value=ticket;notice.value=ticket.status==='confirmed'?'Tiquet confirmat. Ja es pot seleccionar per crear un albarà.':ticket.status==='cancelled'?'Tiquet cancel·lat. Se’n conserva l’historial.':'Esborrany desat.';await load();}
function showNote(id){active.value=null;void router.push({name:'salesDeliveryNotes',query:{note_id:String(id)}});}
async function prepare(){
 if(blocked.value||!canWrite.value||!chosen.value.length)return;const version=generation;busy.value=true;error.value='';
 try{
  const tickets=await Promise.all(chosen.value.map(row=>salesTicketApi('/'+row.id)));if(version!==generation)return;
  if(tickets.some(ticket=>ticket.status!=='confirmed'||ticket.delivery_note))throw {code:'SALES_TICKET_LINKED'};
  if(tickets.some(ticket=>ticket.customer_account_id!==tickets[0].customer_account_id))throw {code:'SALES_TICKET_CUSTOMER'};
  group.value=tickets;reference.value='';documentDate.value=latestDate.value;reviewed.value=false;requestKey=crypto.randomUUID();
 }catch(cause){if(version===generation)error.value=salesTicketError(cause);}finally{if(version===generation)busy.value=false;}
}
async function convert(){
 if(busy.value||!canWrite.value||!validGroup.value)return;const version=generation;busy.value=true;error.value='';
 try{
  const result=await salesTicketApi('/delivery-note',{method:'POST',body:{tickets:group.value.map(ticket=>({id:ticket.id,version:ticket.version})),reference:reference.value,document_date:documentDate.value,reviewed:reviewed.value,request_id:requestKey}});
  if(version!==generation)return;group.value=null;selected.value=[];showNote(result.note_id);
 }catch(cause){if(version===generation)error.value=salesTicketError(cause);}finally{if(version===generation)busy.value=false;}
}
watch([reference,documentDate],()=>reviewed.value=false);
watch([search,status,customer,pendingOnly],()=>selected.value=[]);
watch([()=>company.value?.id,selectedId,()=>user.value?.key],()=>{
 generation++;loadVersion++;rows.value=[];customers.value=[];catalog.value={items:[],units:[]};selected.value=[];active.value=null;group.value=null;loading.value=false;busy.value=false;error.value='';notice.value='';
 from.value=selectedExercise.value?.start_date||'';to.value=selectedExercise.value?.end_date||'';search.value='';status.value='all';customer.value='';pendingOnly.value=false;
 if(company.value&&selectedExercise.value)void load();
},{immediate:true});
onBeforeUnmount(()=>{generation++;loadVersion++;});
</script>
<template>
 <div class="page-heading"><div><h1>Vendes · Tiquets</h1><p class="muted">{{ company?.name }} · Tiquet → albarà → factura de venda</p></div><button class="button primary" :disabled="blocked||!canWrite||!selectedExercise" @click="active={}">Nou tiquet</button></div>
 <p v-if="company&&!companyHasTickets(company)" class="notice">Els tiquets estan desactivats per a aquesta empresa. Pots consultar els documents existents. <RouterLink to="/empresas">Configurar l’empresa</RouterLink></p>
 <p v-if="!selectedExercise" class="notice">Selecciona un exercici per consultar els tiquets.</p>
 <template v-else>
  <form class="filters ticket-filters" @submit.prevent="load"><label>Des de<DateInput v-model="from" name="tickets_from" /></label><label>Fins a<DateInput v-model="to" name="tickets_to" /></label><label>Client<select v-model="customer"><option value="">Tots els clients</option><option v-for="account in customers" :key="account.id" :value="String(account.id)">{{ account.code }} · {{ account.description }}</option></select></label><label>Estat<select v-model="status"><option value="all">Tots</option><option v-for="(label,value) in salesDeliveryStatus" :key="value" :value="value">{{ label }}</option></select></label><label>Buscar<input v-model="search" type="search" placeholder="Referència o client"></label><button class="button" :disabled="blocked">Consultar</button></form>
  <label class="ticket-check"><input v-model="pendingOnly" type="checkbox">Només tiquets confirmats pendents d’albarà</label>
  <p v-if="error&&!group" class="notice error-notice" role="alert">{{ error }}</p><p v-if="notice" class="success-note" role="status">{{ notice }}</p>
  <div class="actions ticket-actions"><span>{{ selected.length }} tiquets seleccionats. Han de ser del mateix client.</span><button class="button primary" :disabled="blocked||!canWrite||!selected.length" @click="prepare">Crear albarà dels tiquets</button><button v-if="selected.length" class="button" :disabled="blocked" @click="selected=[]">Netejar selecció</button></div>
  <p v-if="loading" role="status">Carregant tiquets…</p>
  <div v-else class="table-wrap panel"><table><thead><tr><th>Seleccionar</th><th>Referència</th><th>Data</th><th>Client</th><th>Estat</th><th>Línies</th><th>Accions</th></tr></thead><tbody><tr v-for="ticket in visible" :key="ticket.id"><td><input v-model="selected" type="checkbox" :value="ticket.id" :aria-label="'Seleccionar tiquet '+ticket.reference" :disabled="blocked||!canWrite||!eligible(ticket)||(!!chosenCustomer&&chosenCustomer!==ticket.customer_account_id)"></td><td>{{ ticket.reference }}</td><td>{{ date(ticket.document_date) }}</td><td>{{ ticket.customer_name }}<small class="trade-cell-note">{{ ticket.customer_code }}</small></td><td>{{ ticket.note_id?'Amb albarà':salesDeliveryStatus[ticket.status] }}</td><td>{{ ticket.line_count }}</td><td><div class="actions"><button class="button" :disabled="blocked" @click="open(ticket.id)">Obrir</button><button v-if="ticket.note_id" class="button" :disabled="blocked" @click="showNote(ticket.note_id)">Albarà {{ ticket.note_reference }}</button></div></td></tr><tr v-if="!visible.length"><td colspan="7" class="empty-cell">No hi ha tiquets amb aquests filtres.</td></tr></tbody></table></div>
 </template>
 <SalesDeliveryNoteEditor v-if="active&&selectedExercise" ticket-mode :note="active.id?active:null" :catalog="catalog" :customers="customers" :exercise="selectedExercise" :can-write="canWrite" @close="active=null" @saved="saved" @articles-changed="load" @delivery-note="showNote" />
 <FormDialog v-if="group" title="Crear albarà dels tiquets" :busy="busy" class="ticket-group-dialog" @close="group=null;error=''">
  <p v-if="error" class="notice error-notice" role="alert">{{ error }}</p><p><strong>{{ group[0].customer_name }}</strong> · {{ group.map(ticket=>ticket.reference).join(', ') }}</p>
  <form @submit.prevent="convert"><div class="form-grid"><label>Referència de l’albarà<input v-model="reference" name="ticket_note_reference" maxlength="100" required :disabled="busy"></label><label>Data de l’albarà<DateInput v-model="documentDate" name="ticket_note_date" :min="latestDate" required :disabled="busy" /></label></div>
   <div class="table-wrap"><table><thead><tr><th>Tiquet / article</th><th>Quantitat</th><th>Preu sense IVA</th><th>Dto. %</th><th>IVA %</th></tr></thead><tbody><template v-for="ticket in group" :key="ticket.id"><tr v-for="line in ticket.lines" :key="ticket.id+'-'+line.id"><td>{{ ticket.reference }} · {{ line.description }}</td><td>{{ line.quantity }}</td><td>{{ line.unit_price }}</td><td>{{ line.discount_rate }}</td><td>{{ line.tax_rate }}</td></tr></template></tbody></table></div>
   <div v-if="totals" class="trade-totals"><span>Base<strong>{{ money(totals.base) }} €</strong></span><span>IVA<strong>{{ money(totals.tax_amount) }} €</strong></span><span>Total<strong>{{ money(totals.total) }} €</strong></span></div>
   <p v-if="groupLines.length>100" class="notice error-notice">L’albarà admet fins a 100 línies. Selecciona menys tiquets.</p><p class="muted">Es conservaran els preus originals. L’albarà quedarà en esborrany per revisar i confirmar. La factura posterior admet fins a 40 línies.</p>
   <label class="ticket-check"><input v-model="reviewed" name="ticket_conversion_reviewed" type="checkbox" :disabled="busy">He revisat el client, els tiquets i els imports de l’albarà.</label>
   <div class="actions"><button class="button primary" :disabled="busy||!validGroup">Crear albarà</button><button type="button" class="button" :disabled="busy" @click="group=null;error=''">Cancel·lar</button></div>
  </form>
 </FormDialog>
</template>
<style scoped>
.ticket-filters{gap:10px}.ticket-filters select{max-width:250px}.ticket-check{display:flex;flex-direction:row;align-items:center;gap:8px;margin:12px 0}.ticket-check input{width:auto;min-height:0}.ticket-actions{margin:14px 0;flex-wrap:wrap}.ticket-group-dialog{width:min(1050px,97vw)}.ticket-group-dialog .table-wrap{margin:12px 0}.ticket-group-dialog .trade-totals{margin:12px 0;padding:12px}
</style>
