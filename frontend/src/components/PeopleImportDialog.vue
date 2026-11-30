<script setup>
import {ref,onBeforeUnmount} from 'vue';
import FormDialog from './FormDialog.vue';
import {peopleApi,peopleError} from '../services/people.js';
import {peopleCsvHeaders} from '../../../shared/people-csv.js';
import {downloadCsv} from '../services/report-format.js';
const emit=defineEmits(['close','imported']);
const csv=ref(''),preview=ref(null),busy=ref(false),error=ref(''),reviewed=ref(false),filename=ref('');let alive=true,key=crypto.randomUUID(),generation=0;
function template(){downloadCsv('plantilla-persones.csv',[peopleCsvHeaders.map(([,label])=>label)]);}
async function choose(event){const file=event.target.files[0],ticket=++generation;csv.value='';preview.value=null;reviewed.value=false;error.value='';filename.value=file?.name||'';key=crypto.randomUUID();if(!file)return;if(file.size>500000){error.value=peopleError({code:'PEOPLE_CSV_SIZE'});return;}try{const text=await file.text();if(alive&&ticket===generation)csv.value=text;}catch{if(alive&&ticket===generation)error.value='No s’ha pogut llegir el fitxer.';}}
async function inspect(){if(busy.value||!csv.value)return;busy.value=true;error.value='';preview.value=null;reviewed.value=false;try{const result=await peopleApi('/import/preview',{method:'POST',body:{csv:csv.value}});if(alive)preview.value=result;}catch(cause){if(alive)error.value=peopleError(cause);}finally{if(alive)busy.value=false;}}
async function importRows(){if(busy.value||!preview.value?.ready||!reviewed.value)return;busy.value=true;error.value='';try{const result=await peopleApi('/import',{method:'POST',body:{csv:csv.value,source_hash:preview.value.source_hash,reviewed:true,request_id:key}});if(alive)emit('imported',result);}catch(cause){if(alive){error.value=peopleError(cause);if(cause.code==='PERSON_CHANGED'){preview.value=null;reviewed.value=false;}}}finally{if(alive)busy.value=false;}}
onBeforeUnmount(()=>{alive=false;generation++;});
</script>
<template><FormDialog title="Importar persones CSV" class="people-import-dialog" :busy="busy" @close="emit('close')">
 <p>Importa persones noves amb totes les dades fiscals i de contacte, compte bancari IBAN i condicions de pagament. Els comptes de client i proveïdor es creen automàticament.</p>
 <p class="muted">Màxim 2.000 persones per fitxer CSV UTF-8 (500 KB). Separador: punt i coma, coma o tabulador. Els NIF existents o repetits bloquegen la importació; es conserven les fitxes actuals.</p>
 <button type="button" class="button" :disabled="busy" @click="template">Descarregar plantilla CSV</button>
 <p class="muted">Relació: Persona, Client, Proveïdor o Client i proveïdor. Tipus de pagament: transfer, direct_debit, cash, card o other. Els camps de pagament generals s’apliquen a les dues relacions; les columnes Client i Proveïdor permeten condicions diferents. Actiu: Sí o No (també 1 o 0). Els inactius es conserven a Persones. Deixa buits els camps que no necessitis.</p>
 <label>Fitxer CSV<input type="file" accept=".csv,text/csv" :disabled="busy" @change="choose"></label><p v-if="filename">{{ filename }}</p>
 <p v-if="error" class="notice error-notice" role="alert">{{ error }}</p>
 <button type="button" class="button" :disabled="busy||!csv" @click="inspect">Comprovar fitxer</button>
 <template v-if="preview"><p>{{ preview.rows.length }} persones. {{ preview.ready?'Fitxer preparat per importar.':'Corregeix els errors abans d’importar.' }}</p>
 <div class="table-wrap"><table><thead><tr><th>Fila</th><th>Nom</th><th>NIF</th><th>Relació</th><th>IBAN / pagament</th><th>Actiu</th><th>Resultat</th></tr></thead><tbody><tr v-for="row in preview.rows" :key="row.row"><td>{{ row.row }}</td><td>{{ row.profile?.name }}</td><td>{{ row.profile?.tax_id }}</td><td>{{ row.roles?.map(role=>role==='customer'?'Client':'Proveïdor').join(' / ')||'Persona' }}</td><td><div v-for="(payment,role) in row.payments" :key="role">{{ role==='customer'?'Client':'Proveïdor' }}: {{ payment.iban||'Sense IBAN' }} · {{ payment.payment_method||'Per defecte' }} · {{ payment.due_days }} dies</div></td><td>{{ row.active===false?'No':'Sí' }}</td><td>{{ row.error?peopleError({code:row.error}):'Correcte' }}</td></tr></tbody></table></div>
 <label class="import-review"><input v-model="reviewed" type="checkbox" :disabled="busy||!preview.ready">He revisat les persones, els IBAN i les condicions de pagament.</label></template>
 <div class="actions"><button type="button" class="button primary" :disabled="busy||!preview?.ready||!reviewed" @click="importRows">{{ busy?'Processant…':'Importar persones' }}</button><button type="button" class="button" :disabled="busy" @click="emit('close')">Cancel·lar</button></div>
</FormDialog></template>
<style scoped>.people-import-dialog{width:min(1080px,96vw)}.people-import-dialog p,.people-import-dialog>label,.people-import-dialog>.button{margin-bottom:12px}.import-review{display:flex;align-items:center;gap:8px;margin:16px 0}.import-review input{width:auto;min-height:0}</style>
