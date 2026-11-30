<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {useContext} from '../composables/context.js';
import {useAccess} from '../composables/access.js';
import {api} from '../services/accounting.js';
import {purchaseApi,purchaseError} from '../services/purchases.js';
import {reportDate as date} from '../services/report-format.js';
import ArticleCatalog from '../components/ArticleCatalog.vue';
import FormDialog from '../components/FormDialog.vue';
import ArticleImportDialog from '../components/ArticleImportDialog.vue';
const importing=ref(false);
async function imported(result){importing.value=false;notice.value=result.imported+' articles importats.';await load();}
const {company}=useContext(),{can,user}=useAccess();
const catalog=ref({items:[],units:[],suppliers:[]}),loading=ref(false),error=ref(''),notice=ref(''),prices=ref(null);let generation=0;
const purchaseWriter=computed(()=>can('purchases_read')&&can('purchases_write'));
async function load(){
 const ticket=++generation;if(!company.value)return;loading.value=true;error.value='';
 try{const result=await (can('purchases_read')?purchaseApi('/catalog'):api('/items'));if(ticket===generation)catalog.value={suppliers:[],...result};}
 catch(cause){if(ticket===generation)error.value=purchaseError(cause);}
 finally{if(ticket===generation)loading.value=false;}
}
async function created(){notice.value='Article creat.';await load();}
async function history(item){const ticket=generation;error.value='';try{const rows=await purchaseApi('/items/'+item.id+'/prices');if(ticket===generation)prices.value={item,rows};}catch(cause){if(ticket===generation)error.value=purchaseError(cause);}}
watch([()=>company.value?.id,()=>user.value?.key],()=>{importing.value=false;catalog.value={items:[],units:[],suppliers:[]};prices.value=null;notice.value='';error.value='';void load();},{immediate:true});
onBeforeUnmount(()=>generation++);
</script>
<template>
 <div class="page-heading"><h1>Articles</h1><button v-if="purchaseWriter||can('accounting_write')" class="button" :disabled="loading" @click="importing=true">Importar articles CSV</button></div>
 <ArticleImportDialog v-if="importing" :path="purchaseWriter?'/purchases/items':'/items'" @close="importing=false" @imported="imported" />
 <p v-if="error" class="notice error-notice" role="alert">{{ error }}</p><p v-if="notice" class="success-note" role="status">{{ notice }}</p>
 <ArticleCatalog v-if="company" :key="company.id" :items="catalog.items" :units="catalog.units" :suppliers="catalog.suppliers" :disabled="loading" :can-write="purchaseWriter||can('accounting_write')" :create-path="purchaseWriter?'/purchases/items':'/items'" :show-prices="can('purchases_read')" @updated="load" @created="created" @prices="history" />
  <FormDialog v-if="prices" :title="'Preus de '+prices.item.code" @close="prices=null"><p>Només compres confirmades; IVA exclòs i descompte aplicat. Unitat: {{ prices.item.unit_code }}.</p><div class="table-wrap"><table><thead><tr><th>Data</th><th>Proveïdor</th><th>Factura</th><th>Preu net</th></tr></thead><tbody><tr v-for="(row,index) in prices.rows" :key="index"><td>{{ date(row.document_date) }}</td><td>{{ row.supplier_name }}</td><td>{{ row.reference }}</td><td>{{ row.net_unit_price }} €</td></tr><tr v-if="!prices.rows.length"><td colspan="4">Sense compres confirmades.</td></tr></tbody></table></div></FormDialog>
</template>
