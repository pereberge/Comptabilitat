<script setup>
import {companyHasDeliveryNotes} from '../../../shared/company-sales-features.js';
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {useRoute,useRouter} from 'vue-router';
import {useContext} from '../composables/context.js';
import {useAccess} from '../composables/access.js';
import {api} from '../services/accounting.js';
import {salesDeliveryApi,salesDeliveryError,salesDeliveryStatus} from '../services/sales-delivery-notes.js';
import {reportMoney as money,reportDate as date} from '../services/report-format.js';
import {purchaseLine} from '../../../shared/purchases.js';
import {calculateInvoice} from '../../../shared/invoice-money.js';
import DateInput from '../components/DateInput.vue';
import FormDialog from '../components/FormDialog.vue';
import SalesDeliveryNoteEditor from '../components/SalesDeliveryNoteEditor.vue';
import InvoiceForm from '../components/InvoiceForm.vue';
import InvoiceDetail from '../components/InvoiceDetail.vue';
import PortfolioActionDialog from '../components/PortfolioActionDialog.vue';
const {company,selectedId,selectedExercise}=useContext(),{can}=useAccess(),route=useRoute(),router=useRouter();
const catalog=ref({items:[],units:[]});
const rows=ref([]),customers=ref([]),selected=ref([]),active=ref(null),group=ref(null),proposal=ref(null),invoiceId=ref(null),voiding=ref(null);
const loading=ref(false),busy=ref(false),error=ref(''),notice=ref(''),from=ref(''),to=ref(''),search=ref(''),status=ref('all'),pendingOnly=ref(false),customerFilter=ref('');
const groupPrices=ref({}),groupDate=ref('');let contextVersion=0,loadVersion=0;
const canWrite=computed(()=>can('accounting_write')&&companyHasDeliveryNotes(company.value)),canInvoice=computed(()=>canWrite.value&&selectedExercise.value?.status==='open'),blocked=computed(()=>loading.value||busy.value);
const eligible=row=>row.status==='confirmed'&&!row.active_invoice_id;
const chosenRows=computed(()=>rows.value.filter(row=>selected.value.includes(row.id)));
const chosenCustomer=computed(()=>chosenRows.value[0]?.customer_account_id);
const visible=computed(()=>{const query=search.value.trim().toLocaleLowerCase('ca');return rows.value.filter(row=>(status.value==='all'||row.status===status.value)&&(!pendingOnly.value||eligible(row))&&(!customerFilter.value||String(row.customer_account_id)===customerFilter.value)&&(!query||[row.reference,row.customer_name,row.customer_code].join(' ').toLocaleLowerCase('ca').includes(query)));});
const groupLines=computed(()=>group.value?.notes.flatMap(note=>note.lines.map(line=>{
 let amount;try{amount=purchaseLine({...line,unit_price:line.unit_price===null?groupPrices.value[line.id]:line.unit_price},{unpriced:true});}catch{amount=null;}
 return {note,line,amount};
}))||[]);
const groupTotals=computed(()=>{try{return calculateInvoice(groupLines.value.map(row=>({description:row.line.description,base:row.amount?.base,tax_rate:row.amount?.tax_rate})));}catch{return null;}});
const groupLatest=computed(()=>group.value?.notes.reduce((latest,note)=>note.document_date>latest?note.document_date:latest,'')||'');
const groupDateValid=computed(()=>!!selectedExercise.value&&/^\d{4}-\d{2}-\d{2}$/.test(groupDate.value)&&groupDate.value>=selectedExercise.value.start_date&&groupDate.value<=selectedExercise.value.end_date&&groupDate.value>=groupLatest.value);
async function load(){
 const version=contextVersion,ticket=++loadVersion;if(!company.value||!selectedExercise.value)return;
 loading.value=true;error.value='';
 try{
  const query=new URLSearchParams({...(from.value?{from:from.value}:{}),...(to.value?{to:to.value}:{})});
  const [notes,accounts,articles]=await Promise.all([salesDeliveryApi('?'+query),api('/accounts?kind=subaccount'),api('/items')]);
  if(version!==contextVersion||ticket!==loadVersion)return;
  catalog.value=articles;rows.value=notes;customers.value=accounts.filter(account=>['430','440'].some(prefix=>account.code.startsWith(prefix)));
  selected.value=selected.value.filter(id=>notes.some(note=>note.id===id&&eligible(note)));
  if(route.query.note_id&&!active.value)await openNote(route.query.note_id);
 }catch(cause){if(version===contextVersion&&ticket===loadVersion)error.value=salesDeliveryError(cause);}finally{if(version===contextVersion&&ticket===loadVersion)loading.value=false;}
}
async function openNote(id){
 if(!/^[1-9]\d*$/.test(String(id)))return;const version=contextVersion;busy.value=true;error.value='';
 try{const note=await salesDeliveryApi('/'+id);if(version===contextVersion)active.value=note;}catch(cause){if(version===contextVersion)error.value=salesDeliveryError(cause);}finally{if(version===contextVersion)busy.value=false;}
}
function closeNote(){active.value=null;if(route.query.note_id){const query={...route.query};delete query.note_id;void router.replace({path:route.path,query});}}
async function saved(note){active.value=note;selected.value=[];notice.value=note.status==='confirmed'?'Albarà confirmat. Ja es pot seleccionar per facturar.':note.status==='cancelled'?'Albarà cancel·lat. Se’n conserva l’historial.':'Esborrany desat. Revisa’l i confirma’l abans de facturar.';await load();}
function showInvoice(id){closeNote();invoiceId.value=id;}
async function startGroup(){
 if(blocked.value||!canInvoice.value||!chosenRows.value.length)return;const version=contextVersion;busy.value=true;error.value='';
 try{
  const notes=await Promise.all(chosenRows.value.map(note=>salesDeliveryApi('/'+note.id)));if(version!==contextVersion)return;
  if(notes.some(note=>note.customer_account_id!==notes[0].customer_account_id))throw {code:'SALES_INVOICE_CUSTOMER'};
  groupPrices.value={};group.value={notes};
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date()),period=selectedExercise.value;
  const initial=today<period.start_date?period.start_date:today>period.end_date?period.end_date:today;
  groupDate.value=groupLatest.value>initial?groupLatest.value:initial;
 }catch(cause){if(version===contextVersion)error.value=salesDeliveryError(cause);}finally{if(version===contextVersion)busy.value=false;}
}
async function prepare(){
 if(busy.value||!canInvoice.value||!groupTotals.value||!groupDateValid.value)return;const version=contextVersion;busy.value=true;error.value='';
 try{
  const result=await salesDeliveryApi('/invoice-preview',{method:'POST',body:{exercise_id:Number(selectedId.value),invoice_date:groupDate.value,notes:group.value.notes.map(note=>({id:note.id,version:note.version})),prices:groupLines.value.filter(row=>row.line.unit_price===null).map(row=>({line_id:row.line.id,unit_price:groupPrices.value[row.line.id]}))}});
  if(version===contextVersion){proposal.value=result;group.value=null;}
 }catch(cause){if(version===contextVersion)error.value=salesDeliveryError(cause);}finally{if(version===contextVersion)busy.value=false;}
}
async function posted(result){const version=contextVersion;proposal.value=null;selected.value=[];notice.value='Factura '+result.reference+' comptabilitzada amb els seus rebuts i els vincles als albarans.';await load();if(version===contextVersion)invoiceId.value=result.invoice_id;}
function startVoid(invoice){invoiceId.value=null;voiding.value=invoice;}
async function voided(invoice){const version=contextVersion;voiding.value=null;notice.value='Factura anul·lada. Els albarans conserven l’historial i es poden tornar a facturar.';await load();if(version===contextVersion)invoiceId.value=invoice.id;}
watch([()=>company.value?.id,selectedId],()=>{
 contextVersion++;loadVersion++;catalog.value={items:[],units:[]};rows.value=[];customers.value=[];selected.value=[];active.value=null;group.value=null;proposal.value=null;invoiceId.value=null;voiding.value=null;error.value='';notice.value='';busy.value=false;loading.value=false;
 from.value=selectedExercise.value?.start_date||'';to.value=selectedExercise.value?.end_date||'';customerFilter.value='';search.value='';status.value='all';pendingOnly.value=false;
 if(company.value&&selectedExercise.value)void load();
},{immediate:true});
watch(()=>route.query.note_id,id=>{if(id&&company.value&&selectedExercise.value)void openNote(id);});
onBeforeUnmount(()=>{contextVersion++;loadVersion++;});
</script>
<template>
 <div class="page-heading"><div><h1>Vendes · Albarans</h1><p class="muted">{{ company?.name }} · Albarans confirmats → factura revisada → comptabilització</p></div><button class="button primary" :disabled="blocked||!canWrite||!selectedExercise" @click="active={status:'draft',lines:[{description:'',quantity:'1',unit_price:null,discount_rate:'0',tax_rate:'21'}]}">Nou albarà</button></div>
 <p v-if="company&&!companyHasDeliveryNotes(company)" class="notice">Els albarans estan desactivats. Pots consultar els documents existents. Activa el circuit a la fitxa de l’empresa per crear-ne o modificar-ne.</p>
 <p v-if="!selectedExercise" class="notice">Selecciona un exercici per consultar els albarans.</p>
 <template v-else>
  <form class="filters sales-note-filters" @submit.prevent="load">
   <label>Des de<DateInput v-model="from" name="sales_notes_from" min="1000-01-01" max="9999-12-31" /></label><label>Fins a<DateInput v-model="to" name="sales_notes_to" min="1000-01-01" max="9999-12-31" /></label>
   <label>Client<select v-model="customerFilter"><option value="">Tots els clients</option><option v-for="customer in customers" :key="customer.id" :value="String(customer.id)">{{ customer.code }} · {{ customer.description }}</option></select></label>
   <label>Estat<select v-model="status"><option value="all">Tots</option><option v-for="(label,value) in salesDeliveryStatus" :key="value" :value="value">{{ label }}</option></select></label>
   <label>Buscar<input v-model="search" type="search" placeholder="Referència o client"></label><button class="button" :disabled="blocked">Consultar</button>
  </form>
  <label class="sales-note-check"><input v-model="pendingOnly" type="checkbox">Només albarans confirmats pendents de facturar</label>
  <p v-if="error&&!group" class="notice error-notice" role="alert">{{ error }}</p><p v-if="notice" class="success-note" role="status">{{ notice }}</p>
  <div class="sales-note-selection"><span>{{ selected.length }} albarans seleccionats. Selecciona albarans del mateix client.</span><button class="button primary" :disabled="blocked||!canInvoice||!selected.length" @click="startGroup">Preparar factura dels albarans</button><button v-if="selected.length" class="button" :disabled="blocked" @click="selected=[]">Netejar selecció</button></div>
  <p v-if="selectedExercise.status!=='open'" class="notice">L’exercici està tancat. Cal obrir-lo per comptabilitzar factures.</p>
  <p v-if="loading" role="status">Carregant albarans…</p>
  <div v-else class="table-wrap panel"><table><thead><tr><th>Seleccionar</th><th>Referència</th><th>Data</th><th>Client</th><th>Estat</th><th>Línies</th><th>Accions</th></tr></thead><tbody>
   <tr v-for="note in visible" :key="note.id"><td><input v-model="selected" type="checkbox" :value="note.id" :aria-label="'Seleccionar albarà '+note.reference" :disabled="blocked||!canInvoice||!eligible(note)||(!!chosenCustomer&&chosenCustomer!==note.customer_account_id)"></td><td>{{ note.reference }}</td><td>{{ date(note.document_date) }}</td><td>{{ note.customer_name }}<small class="trade-cell-note">{{ note.customer_code }}</small></td><td><span class="badge">{{ note.active_invoice_id?'Facturat':salesDeliveryStatus[note.status] }}</span></td><td>{{ note.line_count }}</td><td><div class="actions"><button class="button" :disabled="blocked" @click="openNote(note.id)">Obrir</button><button v-if="note.active_invoice_id" class="button" :disabled="blocked" @click="showInvoice(note.active_invoice_id)">Veure factura</button></div></td></tr>
   <tr v-if="!visible.length"><td colspan="7" class="empty-cell">No hi ha albarans amb aquests filtres.</td></tr>
  </tbody></table></div>
 </template>
 <SalesDeliveryNoteEditor v-if="active&&selectedExercise" :note="active.id?active:null" :catalog="catalog" :customers="customers" @articles-changed="load" :exercise="selectedExercise" :can-write="canWrite" @close="closeNote" @saved="saved" @invoice="showInvoice" />
 <FormDialog v-if="group&&selectedExercise" class="sales-note-group-dialog" title="Preparar factura dels albarans" :busy="busy" @close="group=null;error=''">
  <p v-if="error" class="notice error-notice" role="alert">{{ error }}</p>
  <p><strong>{{ group.notes[0].customer_name }}</strong> · {{ group.notes.map(note=>note.reference).join(', ') }}</p>
  <p class="muted">S’inclouran totes les línies dels albarans seleccionats. Completa només els preus que faltin; els originals es conserven.</p>
  <form @submit.prevent="prepare"><label>Data de la factura<DateInput v-model="groupDate" name="sales_group_invoice_date" :min="groupLatest>selectedExercise.start_date?groupLatest:selectedExercise.start_date" :max="selectedExercise.end_date" required :disabled="busy" /></label>
   <div class="table-wrap"><table><thead><tr><th>Albarà / concepte</th><th>Quantitat</th><th>Preu sense IVA</th><th>Descompte %</th><th>IVA %</th><th>Base</th></tr></thead><tbody><tr v-for="row in groupLines" :key="row.line.id"><td><strong>{{ row.note.reference }}</strong><small class="trade-cell-note">{{ row.line.description }}</small></td><td>{{ row.line.quantity }}</td><td><input v-if="row.line.unit_price===null" v-model="groupPrices[row.line.id]" :aria-label="'Preu pendent '+row.note.reference+' '+row.line.description" inputmode="decimal" maxlength="21" required :disabled="busy"><template v-else>{{ row.line.unit_price }}</template></td><td>{{ row.line.discount_rate }}</td><td>{{ row.line.tax_rate }}</td><td>{{ row.amount?.base==null?'Pendent':money(row.amount.base)+' €' }}</td></tr></tbody></table></div>
   <div v-if="groupTotals" class="trade-totals"><span>Base<strong>{{ money(groupTotals.base_total) }} €</strong></span><span>IVA<strong>{{ money(groupTotals.tax_total) }} €</strong></span><span>Total abans de retencions<strong>{{ money(groupTotals.total_amount) }} €</strong></span></div>
   <p v-else class="notice error-notice">Completa els preus i revisa els imports. La factura admet fins a 40 línies, amb bases positives.</p>
   <p v-if="!groupDateValid" class="notice error-notice">La data ha de pertànyer a l’exercici seleccionat i no pot ser anterior als albarans.</p>
   <div class="actions"><button class="button primary" :disabled="busy||!groupTotals||!groupDateValid">Continuar i revisar factura</button><button type="button" class="button" :disabled="busy" @click="group=null;error=''">Tornar al llistat</button></div>
  </form>
 </FormDialog>
 <InvoiceForm v-if="proposal&&selectedExercise" :key="proposal.proposal_hash" direction="issued" :initial-value="proposal.form" :sales-proposal="proposal" :exercise="selectedExercise" @close="proposal=null" @saved="posted" />
 <InvoiceDetail v-if="invoiceId" :invoice-id="invoiceId" @close="invoiceId=null;load()" @void="startVoid" />
 <PortfolioActionDialog v-if="voiding" mode="void" :invoice="voiding" @close="voiding=null" @saved="voided" />
</template>
<style scoped>
.sales-note-filters{gap:10px}.sales-note-filters select{max-width:250px}.sales-note-check{display:flex;flex-direction:row;align-items:center;gap:8px;margin:10px 0}.sales-note-check input{min-height:0}.sales-note-selection{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:14px 0;font-size:13px}.sales-note-group-dialog{width:min(1150px,97vw);padding:16px}.sales-note-group-dialog>p{margin-bottom:12px}.sales-note-group-dialog input{max-width:180px;min-width:100px;width:100%}.sales-note-group-dialog .trade-totals{padding:12px;margin:12px 0}.sales-note-group-dialog .trade-totals strong{font-size:18px}.sales-note-group-dialog .notice{margin:12px 0}.sales-note-group-dialog td{padding:7px}.sales-note-group-dialog .table-wrap{margin:12px 0}
</style>
