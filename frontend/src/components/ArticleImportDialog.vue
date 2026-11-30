<script setup>
import {computed,ref,onBeforeUnmount} from 'vue';
import {api} from '../services/accounting.js';
import {purchaseError} from '../services/purchases.js';
import {articleCsvColumns} from '../../../shared/articles-csv.js';
import {downloadCsv} from '../services/report-format.js';
import FormDialog from './FormDialog.vue';
const props=defineProps({path:{type:String,default:'/items'}}),emit=defineEmits(['close','imported']);
const csv=ref(''),filename=ref(''),preview=ref(null),busy=ref(false),reviewed=ref(false),error=ref('');let alive=true,generation=0,key=crypto.randomUUID();
const invalidRows=computed(()=>preview.value?.rows.filter(row=>row.error)||[]);
function rowError(row){return row.error==='PURCHASE_INVALID_UNIT'?'La unitat «'+row.unit_code+'» no existeix. Deixa la columna Unitat buida per utilitzar «u» o indica el codi d’una unitat existent.':purchaseError({code:row.error});}
function template(){downloadCsv('plantilla-articles.csv',[articleCsvColumns.filter(([key])=>!['supplier_account_code','supplier_code'].includes(key)).map(([,label])=>label)]);}
async function choose(event){const file=event.target.files[0],ticket=++generation;preview.value=null;csv.value='';reviewed.value=false;error.value='';filename.value=file?.name||'';key=crypto.randomUUID();if(!file)return;if(file.size>500000){error.value=purchaseError({code:'ARTICLE_CSV_SIZE'});return;}try{const text=await file.text();if(alive&&ticket===generation)csv.value=text;}catch{if(alive&&ticket===generation)error.value='No s’ha pogut llegir el fitxer.';}}
async function inspect(){if(busy.value||!csv.value)return;busy.value=true;error.value='';preview.value=null;reviewed.value=false;try{const result=await api(props.path+'/import/preview',{method:'POST',body:{csv:csv.value},timeoutMs:60000});if(alive)preview.value=result;}catch(cause){if(alive)error.value=purchaseError(cause);}finally{if(alive)busy.value=false;}}
async function importRows(){if(busy.value||!preview.value?.ready||!reviewed.value)return;busy.value=true;error.value='';try{const result=await api(props.path+'/import',{method:'POST',body:{csv:csv.value,source_hash:preview.value.source_hash,reviewed:true,request_id:key},timeoutMs:60000});if(alive)emit('imported',result);}catch(cause){if(alive){error.value=purchaseError(cause);if(cause.code==='ARTICLE_IMPORT_CHANGED'){preview.value=null;reviewed.value=false;}}}finally{if(alive)busy.value=false;}}
onBeforeUnmount(()=>{alive=false;generation++;});
</script>
<template><FormDialog title="Importar articles CSV" class="article-import-dialog" :busy="busy" @close="emit('close')">
 <p>Importa articles nous amb codi, descripció, unitat, preu sense IVA, tipus d’IVA i estat actiu. També pots indicar la referència del proveïdor.</p>
 <p class="muted">CSV UTF-8 de màxim 250 articles i 500 KB, separat per punt i coma, coma o tabulador. Codi, descripció i IVA són obligatoris. Els codis existents o repetits bloquegen el fitxer.</p>
 <button type="button" class="button" :disabled="busy" @click="template">Descarregar plantilla CSV</button>
 <p class="muted">IVA: percentatge entre 0 i 100 (per exemple, 21, 10, 4 o 0). Preu: buit si no consta. Unitat: codi d’una unitat existent o buit per utilitzar «u». Actiu: 1 o 0. Compte proveïdor: codi comptable complet, si s’indica el codi del proveïdor.</p>
 <label>Fitxer CSV<input type="file" accept=".csv,text/csv" :disabled="busy" @change="choose"></label><p v-if="filename">{{ filename }}</p>
 <p v-if="error" class="notice error-notice" role="alert">{{ error }}</p><button type="button" class="button" :disabled="busy||!csv" @click="inspect">Comprovar fitxer</button>
 <template v-if="preview"><p>{{ preview.rows.length }} articles. {{ preview.ready?'Fitxer preparat per importar.':'Corregeix els errors abans d’importar.' }}</p>
 <div class="table-wrap"><table><thead><tr><th>Fila</th><th>Codi</th><th>Descripció</th><th>Unitat</th><th>Preu</th><th>IVA</th><th>Actiu</th><th>Proveïdor</th><th>Resultat</th></tr></thead><tbody><tr v-for="row in preview.rows" :key="row.row"><td>{{ row.row }}</td><td>{{ row.code }}</td><td>{{ row.description }}</td><td>{{ row.unit_code }}</td><td>{{ row.sales_price??'Sense preu' }}</td><td>{{ row.tax_rate }} %</td><td>{{ row.active===0?'No':'Sí' }}</td><td>{{ row.supplier_account_code }} {{ row.supplier_code }}</td><td>{{ row.error?rowError(row):'Correcte' }}</td></tr></tbody></table></div>
 <div v-if="!preview.ready" id="article-import-blockers" class="notice error-notice" role="alert"><p>La casella de revisió està desactivada perquè el fitxer conté errors. Corregeix-los, torna a seleccionar el CSV i prem «Comprovar fitxer».</p><ul><li v-for="row in invalidRows" :key="row.row">Fila {{ row.row }}<template v-if="row.code"> ({{ row.code }})</template>: {{ rowError(row) }}</li></ul></div>
 <label class="import-review"><input v-model="reviewed" type="checkbox" :disabled="busy||!preview.ready" :aria-describedby="!preview.ready?'article-import-blockers':undefined">He revisat els articles, els preus i els tipus d’IVA.</label></template>
 <div class="actions"><button type="button" class="button primary" :disabled="busy||!preview?.ready||!reviewed" @click="importRows">{{ busy?'Processant…':'Importar articles' }}</button><button type="button" class="button" :disabled="busy" @click="emit('close')">Cancel·lar</button></div>
</FormDialog></template>
<style scoped>.article-import-dialog{width:min(1080px,96vw)}.article-import-dialog p,.article-import-dialog>label,.article-import-dialog>.button{margin-bottom:12px}.import-review{display:flex;align-items:center;gap:8px;margin:16px 0}.import-review input{width:auto;min-height:0}</style>
