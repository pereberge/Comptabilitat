<script setup>
import {computed,onBeforeUnmount,onMounted,ref,watch} from 'vue';
import {api} from '../services/accounting.js';
import {purchaseError} from '../services/purchases.js';
import FormDialog from './FormDialog.vue';
const props=defineProps({items:{type:Array,default:()=>[]},units:{type:Array,default:()=>[]},suppliers:{type:Array,default:()=>[]},canWrite:Boolean,disabled:Boolean,showPrices:Boolean,selectable:Boolean,creationOnly:Boolean,createPath:{type:String,default:'/items'}}),emit=defineEmits(['created','updated','prices','selected','close']);
const editing=ref(null),priceText=ref(''),taxText=ref('21');let priceKey='';
const search=ref(''),creating=ref(false),busy=ref(false),error=ref(''),form=ref({}),unitMode=ref('');let requestKey='',disposed=false;
const results=computed(()=>{const query=search.value.trim().toLocaleLowerCase('ca');return props.items.filter(item=>!query||[item.code,item.description,item.unit_code].join(' ').toLocaleLowerCase('ca').includes(query));});
const baseUnits=computed(()=>props.units.filter(unit=>unit.dimension===form.value.unit?.dimension&&!unit.base_unit_id));
watch(()=>form.value.unit?.dimension,()=>{if(form.value.unit)form.value.unit.base_unit_id='';});
function startNew(){if(props.disabled||!props.canWrite)return;form.value={code:'',description:'',sales_price:'',tax_rate:'21',supplier_account_id:'',supplier_code:'',unit:{code:'',name:'',dimension:'unit',base_unit_id:'',conversion_factor:'1'}};unitMode.value='';requestKey=crypto.randomUUID();error.value='';creating.value=true;}
function closeNew(){creating.value=false;if(props.creationOnly)emit('close');}
onMounted(()=>{if(props.creationOnly)startNew();});
async function save(){
 if(busy.value||!props.canWrite)return;busy.value=true;error.value='';
 try{
  const body={code:form.value.code,description:form.value.description,sales_price:form.value.sales_price,tax_rate:form.value.tax_rate,request_id:requestKey,...(unitMode.value==='new'?{unit:form.value.unit}:unitMode.value?{unit_id:Number(unitMode.value)}:{}),...(form.value.supplier_account_id?{supplier_account_id:form.value.supplier_account_id,supplier_code:form.value.supplier_code}:{})};
  const item=await api(props.createPath,{method:'POST',body});if(!disposed){creating.value=false;search.value='';emit('created',{...item,active:1,unit_code:unitMode.value==='new'?form.value.unit.code:props.units.find(unit=>String(unit.id)===unitMode.value)?.code||'u'});}
 }catch(cause){if(!disposed)error.value=purchaseError(cause);}finally{if(!disposed)busy.value=false;}
}
function editPrice(item){if(props.disabled||!props.canWrite)return;editing.value=item;priceText.value=item.sales_price??'';taxText.value=item.tax_rate??'21';priceKey=crypto.randomUUID();error.value='';}
async function savePrice(){
 if(busy.value||!props.canWrite||!editing.value)return;busy.value=true;error.value='';
 try{const item=await api(props.createPath+'/'+editing.value.id+'/price',{method:'PATCH',body:{sales_price:priceText.value,previous_price:editing.value.sales_price??null,tax_rate:taxText.value,previous_tax_rate:editing.value.tax_rate??'21.00',request_id:priceKey}});if(!disposed){editing.value=null;emit('updated',item);}}
 catch(cause){if(!disposed)error.value=purchaseError(cause);}finally{if(!disposed)busy.value=false;}
}
onBeforeUnmount(()=>disposed=true);
</script>
<template>
 <section v-if="!creationOnly" class="article-catalog" aria-label="Llista d’articles">
  <div class="article-catalog-heading"><div><h2>Articles</h2><p class="muted">Catàleg de l’empresa compartit per compres i vendes. La unitat es defineix dins de cada article.</p></div><button type="button" class="button primary" :disabled="disabled||!canWrite" @click="startNew">Nou article</button></div>
  <label class="article-catalog-search">Buscar article<input v-model="search" type="search" name="article_search" placeholder="Codi, descripció o unitat"></label>
  <div class="table-wrap panel"><table><thead><tr><th>Codi</th><th>Article</th><th>Unitat</th><th>Preu venda sense IVA</th><th>IVA</th><th>Estat</th><th v-if="showPrices||selectable||canWrite">Accions</th></tr></thead><tbody>
   <tr v-for="item in results" :key="item.id"><td>{{ item.code }}</td><td>{{ item.description }}</td><td>{{ item.unit_code||units.find(unit=>unit.id===item.unit_id)?.code||'—' }}</td><td>{{ item.sales_price==null?'Sense preu':item.sales_price+' €' }}</td><td>{{ item.tax_rate??'21.00' }} %</td><td>{{ item.active===false||item.active===0?'Inactiu':'Actiu' }}</td><td v-if="showPrices||selectable||canWrite"><button v-if="canWrite" type="button" class="button" :disabled="disabled" @click="editPrice(item)">Preu de venda</button><button v-if="selectable" type="button" class="button" :disabled="disabled||item.active===false||item.active===0" @click="emit('selected',item)">Utilitzar article</button><button v-if="showPrices" type="button" class="button" :disabled="disabled" @click="emit('prices',item)">Històric de preus</button></td></tr>
   <tr v-if="!results.length"><td :colspan="showPrices||selectable||canWrite?7:6" class="empty-cell">{{ items.length?'No hi ha articles amb aquesta cerca.':'Encara no hi ha articles. Utilitza «Nou article» per crear-ne un.' }}</td></tr>
  </tbody></table></div>
 </section>
 <FormDialog v-if="creating" class="article-editor-dialog" title="Nou article" :busy="busy" @close="closeNew">
  <p v-if="error" class="notice error-notice" role="alert">{{ error }}</p>
  <form @submit.prevent="save"><fieldset :disabled="busy"><div class="form-grid">
   <label>Codi de l’article<input v-model="form.code" name="article_code" maxlength="60" required autofocus></label><label>Descripció<input v-model="form.description" name="article_description" maxlength="300" required></label>
   <label>Preu de venda sense IVA, opcional<input v-model="form.sales_price" name="article_sales_price" inputmode="decimal" maxlength="21" placeholder="Sense preu"></label>
   <label>Tipus IVA (%)<input v-model="form.tax_rate" name="article_tax_rate" inputmode="decimal" maxlength="6" required></label>
   <label>Unitat de l’article<select v-model="unitMode" name="article_unit"><option value="">Unitats (u)</option><option v-for="unit in units" :key="unit.id" :value="String(unit.id)">{{ unit.code }} · {{ unit.name }}</option><option value="new">Definir una altra unitat per a l’article…</option></select></label>
   <template v-if="suppliers.length"><label>Proveïdor habitual, opcional<select v-model="form.supplier_account_id"><option value="">Sense referència específica</option><option v-for="supplier in suppliers" :key="supplier.id" :value="supplier.id">{{ supplier.description }}</option></select></label><label v-if="form.supplier_account_id">Codi del proveïdor<input v-model="form.supplier_code" maxlength="100"></label></template>
  </div>
  <section v-if="unitMode==='new'" class="article-unit-fields"><h3>Unitat de l’article</h3><div class="form-grid">
   <label>Codi de la unitat<input v-model="form.unit.code" name="article_unit_code" maxlength="20" placeholder="kg" required></label><label>Nom<input v-model="form.unit.name" name="article_unit_name" maxlength="100" required></label>
   <label>Tipus<select v-model="form.unit.dimension"><option value="unit">Unitats</option><option value="mass">Massa</option><option value="volume">Volum</option><option value="time">Temps</option><option value="other">Altres</option></select></label>
   <label>Unitat base, opcional<select v-model="form.unit.base_unit_id"><option value="">Aquesta és la unitat base</option><option v-for="unit in baseUnits" :key="unit.id" :value="unit.id">{{ unit.code }} · {{ unit.name }}</option></select></label>
   <label v-if="form.unit.base_unit_id">Equivalència: 1 unitat =<input v-model="form.unit.conversion_factor" inputmode="decimal" required><small>Quantitat en la unitat base.</small></label>
  </div></section></fieldset><div class="actions"><button class="button primary" :disabled="busy">Crear article</button><button type="button" class="button" :disabled="busy" @click="closeNew">Cancel·lar</button></div></form>
 </FormDialog>
 <FormDialog v-if="editing" title="Preu de venda" :busy="busy" @close="editing=null"><p>{{ editing.code }} &middot; {{ editing.description }}</p><p v-if="error" class="notice error-notice" role="alert">{{ error }}</p><form @submit.prevent="savePrice"><label>Preu sense IVA<input v-model="priceText" name="article_edit_sales_price" inputmode="decimal" maxlength="21" :disabled="busy" placeholder="Sense preu"></label><label>Tipus IVA (%)<input v-model="taxText" name="article_edit_tax_rate" inputmode="decimal" maxlength="6" :disabled="busy" required></label><p class="muted">Deixa el camp buit per no proposar cap preu. Les factures existents conserven els imports.</p><div class="actions"><button class="button primary" :disabled="busy">Desar preu</button><button type="button" class="button" :disabled="busy" @click="editing=null">Cancel·lar</button></div></form></FormDialog>
</template>
<style scoped>
.article-catalog-heading{display:flex;justify-content:space-between;align-items:center;gap:16px;margin:18px 0}.article-catalog-heading h2{margin-bottom:5px}.article-catalog-search{max-width:460px;margin-bottom:14px}.article-editor-dialog{width:min(800px,96vw)}.article-editor-dialog fieldset{border:0;margin:0;padding:0;min-width:0}.article-editor-dialog input,.article-editor-dialog select{min-width:0;width:100%}.article-editor-dialog .actions{margin-top:16px}.article-unit-fields{padding:12px;margin:10px 0;border:1px solid #dce4ee;border-radius:8px}.article-unit-fields h3{font-size:15px;margin-bottom:12px}@media(max-width:600px){.article-catalog-heading{align-items:flex-start;flex-direction:column}}
</style>
