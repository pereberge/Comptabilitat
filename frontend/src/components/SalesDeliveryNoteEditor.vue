<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {salesTicketApi,salesTicketError} from '../services/sales-tickets.js';
import {salesQuoteApi,salesQuoteError,salesQuoteStatus} from '../services/sales-quotes.js';
import FormDialog from './FormDialog.vue';
import ArticleCatalog from './ArticleCatalog.vue';
import DateInput from './DateInput.vue';
import SubaccountInput from './SubaccountInput.vue';
import {purchaseTotals} from '../../../shared/purchases.js';
import {reportMoney as money,reportDate as date} from '../services/report-format.js';
import {salesDeliveryApi,salesDeliveryError,salesDeliveryStatus} from '../services/sales-delivery-notes.js';
const props=defineProps({note:Object,ticketMode:Boolean,quoteMode:Boolean,deliveryBusy:Boolean,deliveryError:String,catalog:{type:Object,default:()=>({items:[],units:[]})},customers:{type:Array,required:true},exercise:{type:Object,required:true},canWrite:Boolean}),emit=defineEmits(['close','saved','invoice','delivery-note','pdf','print','email','articles-changed']);
const documentApi=(...args)=>(props.quoteMode?salesQuoteApi:props.ticketMode?salesTicketApi:salesDeliveryApi)(...args),documentError=cause=>(props.quoteMode?salesQuoteError:props.ticketMode?salesTicketError:salesDeliveryError)(cause);
const documentLabel=computed(()=>props.quoteMode?'pressupost':props.ticketMode?'tiquet':'albarà');
const documentTitle=computed(()=>props.quoteMode?(props.note?'Pressupost · '+props.note.reference:'Nou pressupost'):props.ticketMode?(props.note?'Tiquet de venda · '+props.note.reference:'Nou tiquet de venda'):(props.note?'Albarà de venda · '+props.note.reference:'Nou albarà de venda'));
const linkedDelivery=computed(()=>props.ticketMode?props.note?.delivery_note:null);
const form=ref({}),baseline=ref(''),busy=ref(false),error=ref(''),reviewed=ref(false),cancelReason=ref('');let saveKey='',confirmKey='',cancelKey='',disposed=false;
const emptyLine=()=>({item_id:null,description:'',quantity:'1',unit_price:'',discount_rate:'0',tax_rate:'21'});
watch(()=>props.note,note=>{
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
 const initial=props.quoteMode?today:today>=props.exercise.start_date&&today<=props.exercise.end_date?today:props.exercise.start_date;
 form.value={customer_account_id:note?.customer_account_id||'',reference:note?.reference||'',document_date:note?.document_date||initial,notes:note?.notes||'',...(props.quoteMode?{valid_until:note?.valid_until||new Date(Date.parse(initial+'T00:00:00Z')+30*86400000).toISOString().slice(0,10)}:{}),lines:note?.lines.map(line=>({item_id:line.item_id,description:line.description,quantity:line.quantity,unit_price:line.unit_price??'',discount_rate:line.discount_rate,tax_rate:line.tax_rate}))||[emptyLine()]};
 baseline.value=JSON.stringify(form.value);reviewed.value=false;cancelReason.value='';error.value='';saveKey=crypto.randomUUID();confirmKey=crypto.randomUUID();cancelKey=crypto.randomUUID();
},{immediate:true});
watch(form,()=>{reviewed.value=false;},{deep:true});
const editable=computed(()=>props.canWrite&&(!props.note||props.note.status==='draft'&&!props.note.tickets?.length));
const articleLine=ref(null),addedItems=ref([]);
const articleItems=computed(()=>[...props.catalog.items,...addedItems.value.filter(item=>!props.catalog.items.some(existing=>String(existing.id)===String(item.id)))]);
function selectItem(line){const item=articleItems.value.find(item=>String(item.id)===String(line.item_id));if(item){line.description=item.description;if(item.tax_rate!=null)line.tax_rate=item.tax_rate;if(props.ticketMode||props.quoteMode)line.unit_price=item.sales_price??'';}}
function chooseArticle(item){if(!editable.value||busy.value||!form.value.lines.includes(articleLine.value))return;const line=articleLine.value;if(String(line.item_id)!==String(item.id)){line.item_id=item.id;selectItem(line);}articleLine.value=null;}
function articleCreated(item){addedItems.value.push(item);chooseArticle(item);emit('articles-changed');}
const dirty=computed(()=>JSON.stringify(form.value)!==baseline.value);
const totals=computed(()=>{try{return purchaseTotals(form.value.lines);}catch{return null;}});
const quoteValid=computed(()=>!props.quoteMode||!!form.value.valid_until&&form.value.valid_until>=form.value.document_date&&form.value.lines.every(line=>line.item_id)&&new Set(form.value.lines.map(line=>line.item_id)).size===form.value.lines.length);
const quoteOutOfValidity=computed(()=>props.quoteMode&&(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date())<form.value.document_date||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date())>form.value.valid_until));
const activeInvoice=computed(()=>props.note?.invoices?.find(invoice=>invoice.status!=='void'));
async function execute(action){
 if(busy.value||props.deliveryBusy||!props.canWrite)return;
 if(action==='save'&&(!editable.value||!form.value.customer_account_id||!totals.value||(props.ticketMode||props.quoteMode)&&totals.value.unpriced||!quoteValid.value))return;
 if(action==='confirm'&&(!props.note?.id||props.note.status!=='draft'||dirty.value||!reviewed.value||quoteOutOfValidity.value))return;
 if(action==='accept'&&(!props.quoteMode||props.note?.status!=='confirmed'||dirty.value||!reviewed.value||quoteOutOfValidity.value))return;
 if(action==='cancel'&&(!props.note?.id||props.note.status==='cancelled'||dirty.value||activeInvoice.value||linkedDelivery.value||!cancelReason.value.trim()))return;
 busy.value=true;error.value='';
 try{
  const result=action==='save'?await documentApi(props.note?.id?'/'+props.note.id:'',{method:props.note?.id?'PATCH':'POST',body:{...form.value,version:props.note?.version,request_id:saveKey}}):await documentApi('/'+props.note.id+'/'+action,{method:'POST',body:{version:props.note.version,request_id:action==='confirm'||action==='accept'?confirmKey:cancelKey,...(action==='confirm'||action==='accept'?{reviewed:true}:{reason:cancelReason.value})}});
  if(!disposed)emit('saved',result);
 }catch(cause){if(!disposed)error.value=documentError(cause);}finally{if(!disposed)busy.value=false;}
}
onBeforeUnmount(()=>disposed=true);
</script>
<template>
 <FormDialog class="sales-note-dialog" :title="documentTitle" :busy="busy||deliveryBusy" @close="emit('close')">
  <p v-if="error||deliveryError" class="notice error-notice" role="alert">{{ error||deliveryError }}</p>
  <p v-if="note?.tickets?.length" class="notice">Albarà creat amb els tiquets {{ note.tickets.map(ticket=>ticket.reference).join(', ') }}. Es conserven les línies originals dels tiquets.</p>
  <p v-if="note" class="sales-note-state"><span class="badge">{{ quoteMode?salesQuoteStatus[note.status]:salesDeliveryStatus[note.status] }}</span><span>Confirmar el document no crea cap assentament.</span></p>
  <p v-if="quoteMode && note?.customer_snapshot" class="muted">Client del document: {{ note.customer_snapshot.name }} &middot; {{ note.customer_snapshot.tax_id }}</p>
  <p v-if="quoteMode&&quoteOutOfValidity" class="notice">El pressupost no és vigent. Revisa les dates abans de confirmar o acceptar.</p>
  <form @submit.prevent="execute('save')">
   <fieldset :disabled="busy||deliveryBusy||!editable">
    <div class="sales-note-grid">
     <label>Referència<input v-model="form.reference" name="sales_note_reference" maxlength="100" required></label>
     <label>Data<DateInput v-model="form.document_date" name="sales_note_date" min="1000-01-01" max="9999-12-31" required /></label>
     <label v-if="quoteMode">Vàlid fins al<DateInput v-model="form.valid_until" name="quote_valid_until" :min="form.document_date" max="9999-12-31" required /></label>
     <div class="sales-note-client"><span>Client</span><SubaccountInput v-model="form.customer_account_id" :accounts="customers" :label="quoteMode?'Client del pressupost':ticketMode?'Client del tiquet':'Client de l’albarà'" :disabled="busy||deliveryBusy||!editable" /></div>
    </div>
    <div class="table-wrap"><table class="sales-note-lines"><thead><tr><th>Article / concepte</th><th>Quantitat</th><th>Preu sense IVA</th><th>Descompte %</th><th>IVA %</th><th></th></tr></thead><tbody>
     <tr v-for="(line,index) in form.lines" :key="index"><td><select v-model="line.item_id" :aria-label="'Article '+(index+1)" :required="quoteMode" @change="selectItem(line)"><option :value="null">{{ quoteMode?'Selecciona un article':'Concepte lliure' }}</option><option v-for="item in articleItems.filter(item=>item.active||String(item.id)===String(line.item_id))" :key="item.id" :value="item.id">{{ item.code }} &middot; {{ item.description }} ({{ item.unit_code }})</option></select><button v-if="editable" type="button" class="button" :aria-label="'Crear article '+(index+1)" @click="articleLine=line">Nou article</button><input v-model="line.description" :aria-label="'Concepte '+(index+1)" maxlength="300" required></td><td><input v-model="line.quantity" :aria-label="'Quantitat '+(index+1)" inputmode="decimal" maxlength="21" required><small>{{ articleItems.find(item=>String(item.id)===String(line.item_id))?.unit_code }}</small></td><td><input v-model="line.unit_price" :aria-label="'Preu '+(index+1)" inputmode="decimal" maxlength="21" :required="ticketMode||quoteMode" :placeholder="ticketMode||quoteMode?'Preu obligatori':'Sense preu'"></td><td><input v-model="line.discount_rate" :aria-label="'Descompte '+(index+1)" inputmode="decimal" maxlength="9" required></td><td><input v-model="line.tax_rate" :aria-label="'IVA '+(index+1)" inputmode="decimal" maxlength="6" required></td><td><button v-if="editable&&form.lines.length>1" type="button" class="button" @click="form.lines.splice(index,1)">Treure</button></td></tr>
    </tbody></table></div>
    <button v-if="editable" type="button" class="button" :disabled="form.lines.length>=100" @click="form.lines.push(emptyLine())">Afegir línia</button>
    <label class="sales-note-notes">Observacions<textarea v-model="form.notes" name="sales_note_notes" maxlength="1000" rows="2"></textarea></label>
   </fieldset>
   <p v-if="!totals" class="notice error-notice">Revisa les quantitats, els preus i els percentatges.</p>
   <div v-else class="trade-totals"><span>Base<strong>{{ money(totals.base) }} €</strong></span><span>IVA<strong>{{ money(totals.tax_amount) }} €</strong></span><span>{{ totals.unpriced?'Total parcial':'Total' }}<strong>{{ money(totals.total) }} €</strong></span></div>
   <p v-if="ticketMode&&totals?.unpriced" class="notice">Completa tots els preus abans de desar el tiquet.</p>
   <p v-if="!ticketMode&&!quoteMode&&totals?.unpriced" class="notice">Hi ha línies sense preu. Es podran completar abans de preparar la factura; els imports mostrats són parcials.</p>
   <p v-if="quoteMode&&!quoteValid" class="notice error-notice">Completa la validesa i selecciona articles diferents a totes les línies.</p>
   <template v-if="(note?.status==='draft'||quoteMode && note?.status==='confirmed')&&canWrite">
    <p v-if="dirty" class="muted">Desa els canvis abans de confirmar el document.</p>
    <label class="sales-note-review"><input v-model="reviewed" :name="quoteMode?'sales_quote_reviewed':ticketMode?'sales_ticket_reviewed':'sales_note_reviewed'" type="checkbox" :disabled="busy||deliveryBusy||dirty">{{ quoteMode && note?.status==='confirmed'?'He confirmat que el client ha acceptat aquest pressupost.':'He revisat el client, les quantitats i les dades del document.' }}</label>
   </template>
   <div class="actions sales-note-actions">
    <button v-if="editable" type="submit" class="button primary" :disabled="busy||deliveryBusy||!totals||!form.customer_account_id||((ticketMode||quoteMode)&&totals.unpriced)||!quoteValid">Desar esborrany</button>
    <button v-if="note?.status==='draft'&&canWrite" type="button" class="button primary" :disabled="busy||deliveryBusy||dirty||!reviewed||quoteOutOfValidity" @click="execute('confirm')">Confirmar {{ documentLabel }}</button>
    <button v-if="quoteMode && note?.status==='confirmed'&&canWrite" type="button" class="button primary" :disabled="busy||deliveryBusy||dirty||!reviewed||quoteOutOfValidity" @click="execute('accept')">Marcar acceptat</button>
    <button v-if="quoteMode && note?.id" type="button" class="button" :disabled="busy||deliveryBusy||dirty" @click="emit('pdf',note)">Descarregar PDF</button>
    <button v-if="quoteMode && note?.id" type="button" class="button" :disabled="busy||deliveryBusy||dirty" @click="emit('print',note)">Imprimir</button>
    <button v-if="quoteMode&&['confirmed','accepted'].includes(note?.status)" type="button" class="button" :disabled="busy||deliveryBusy||dirty||quoteOutOfValidity" @click="emit('email',note)">Preparar correu</button>
    <button type="button" class="button" :disabled="busy||deliveryBusy" @click="emit('close')">Tancar</button>
   </div>
  </form>
  <p v-if="linkedDelivery" class="notice">Tiquet inclòs a l’albarà {{ linkedDelivery.reference }}. <button class="button" :disabled="busy||deliveryBusy" @click="emit('delivery-note',linkedDelivery.id)">Veure albarà</button></p>
  <section v-if="note?.invoices?.length" class="sales-note-invoices"><h3>Factures vinculades</h3><p v-for="invoice in note.invoices" :key="invoice.invoice_id"><button type="button" class="button" :disabled="busy||deliveryBusy" @click="emit('invoice',invoice.invoice_id)">Factura {{ invoice.reference }}</button> · {{ date(invoice.invoice_date) }} · {{ invoice.status==='void'?'Anul·lada':'Activa' }}</p></section>
  <p v-if="activeInvoice" class="notice">Aquest albarà té una factura activa. Gestiona’n l’anul·lació des de la factura per conservar els vincles.</p>
  <p v-if="note?.status==='cancelled'" class="notice">Motiu de cancel·lació: {{ note.cancel_reason }}</p>
  <details v-else-if="note&&canWrite&&!activeInvoice&&!linkedDelivery" class="sales-note-cancel"><summary>Cancel·lar {{ documentLabel }}</summary><label>Motiu<textarea v-model="cancelReason" maxlength="1000" rows="2" :disabled="busy||deliveryBusy"></textarea></label><button type="button" class="button clear-danger" :disabled="busy||deliveryBusy||dirty||!cancelReason.trim()" @click="execute('cancel')">Cancel·lar i conservar l’historial</button></details>
 </FormDialog>
 <ArticleCatalog v-if="articleLine&&editable" creation-only @close="articleLine=null" :items="articleItems" :units="catalog.units" :can-write="canWrite" @created="articleCreated" />
</template>
<style scoped>
.sales-note-dialog{width:min(1180px,97vw);max-height:96dvh;padding:16px}.sales-note-dialog fieldset{border:0;padding:0;margin:0;min-width:0}.sales-note-grid{display:grid;grid-template-columns:1fr 1fr 2fr;gap:12px}.sales-note-dialog :deep(input),.sales-note-dialog textarea{width:100%;min-width:0}.sales-note-dialog textarea{font:inherit;padding:7px;border:1px solid #cbd5e1;border-radius:6px}.sales-note-dialog :deep(input){min-height:32px;padding:5px 7px}.sales-note-lines{min-width:650px}.sales-note-lines td:first-child>select{width:100%;min-height:32px;margin-bottom:5px}.sales-note-lines td:first-child>button{margin-bottom:5px}.sales-note-lines td,.sales-note-lines th{padding:6px}.sales-note-lines th:first-child{width:36%}.sales-note-lines td:not(:first-child){width:13%}.sales-note-state,.sales-note-review{display:flex;align-items:center;gap:10px;margin:10px 0;font-size:12px}.sales-note-review{flex-direction:row}.sales-note-review input{width:auto;min-height:0}.sales-note-notes{margin-top:10px}.sales-note-actions{margin:12px 0}.sales-note-invoices,.sales-note-cancel{padding-top:12px;margin-top:12px;border-top:1px solid #dce4ee}.sales-note-invoices p{margin-top:8px}.sales-note-cancel summary{cursor:pointer;margin-bottom:10px}.sales-note-dialog .trade-totals{margin:10px 0;padding:10px}.sales-note-dialog .trade-totals strong{font-size:17px}@media(max-width:700px){.sales-note-grid{grid-template-columns:1fr 1fr}.sales-note-client{grid-column:1/-1}.sales-note-dialog :deep(input),.sales-note-dialog textarea{font-size:16px}}
</style>
