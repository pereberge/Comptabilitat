<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue';
import {useRoute} from 'vue-router';
import {useContext} from '../composables/context.js';
import {useAccess} from '../composables/access.js';
import {peopleApi,peopleError} from '../services/people.js';
import PartyProfileFields from '../components/PartyProfileFields.vue';
import PartyPaymentFields from '../components/PartyPaymentFields.vue';
import SepaMandateFields from '../components/SepaMandateFields.vue';
import {emptyPartyPaymentProfile} from '../../../shared/party-payments.js';
import {emptySepaMandate} from '../../../shared/sepa.js';
import {downloadCsv} from '../services/report-format.js';
import {directoryPeople,peopleCsvRows,personRole,paymentCsvColumns,peopleTransferCsvRows} from '../services/people-list.js';
import {partyProfileFields,accountPartyType,emptyPartyProfile} from '../../../shared/account-party.js';
import {partyTaxId} from '../../../shared/party-identity.js';
import {partyText} from '../locales/parties.js';
import FormDialog from '../components/FormDialog.vue';
import DocumentLists from '../components/DocumentLists.vue';
import {documentListTitles} from '../../../shared/document-lists.js';
import PeopleImportDialog from '../components/PeopleImportDialog.vue';
const importing=ref(false),existingPerson=ref(''),activity=ref('all');
async function imported(result){importing.value=false;notice.value=result.imported+' persones importades.';await load();}
const {company}=useContext(),{user,can}=useAccess(),route=useRoute();
const sections={persones:{title:'Persones',role:'all',file:'persones'},clients:{title:'Clients',role:'customer',file:'clients'},proveidors:{title:'Proveïdors',role:'supplier',file:'proveidors'}};
const section=computed(()=>Object.hasOwn(sections,route.query.tipus)?sections[route.query.tipus]:null);
const documentKind=computed(()=>Object.hasOwn(documentListTitles,route.query.tipus)?route.query.tipus:'');
const exportLabel=computed(()=>section.value?.title.toLocaleLowerCase('ca')||'persones');
const records=ref([]),notice=ref(''),form=ref(null),formBusy=ref(false),formError=ref(''),reviewed=ref(false),sourceAccount=ref(''),loading=ref(false),error=ref(''),search=ref(''),role=ref('all'),selected=ref(null);let generation=0,contextVersion=0,requestKey='';
const people=computed(()=>directoryPeople(records.value,section.value?.role||'all'));
const visible=computed(()=>{const query=search.value.trim().toLocaleLowerCase('ca'),tax=partyTaxId(query);return people.value.filter(person=>(activity.value==='all'||activity.value==='active'&&person.active!==false||activity.value==='inactive'&&person.active===false)&&(role.value==='all'||role.value==='both'&&person.roles.length===2||person.roles.includes(role.value))&&(!query||[...Object.values(person.fields).flat(),...person.accounts.map(account=>account.code)].some(value=>value.toLocaleLowerCase('ca').includes(query))||!!tax&&person.tax_id.includes(tax)));});
async function load(){
 const ticket=++generation;if(!company.value)return;loading.value=true;error.value='';
 try{const result=await peopleApi();if(ticket===generation)records.value=result;}
 catch(cause){if(ticket===generation)error.value=peopleError(cause);}finally{if(ticket===generation)loading.value=false;}
}
function exportPeople(){if(!loading.value&&!error.value&&visible.value.length)downloadCsv(section.value.file+'-'+company.value.id+'.csv',section.value.role==='all'?peopleTransferCsvRows(visible.value):peopleCsvRows(visible.value));}
function exportAccounts(){
 if(loading.value||error.value||!visible.value.length)return;
 const fields=Object.keys(partyProfileFields);
 downloadCsv('fitxes-'+section.value.file+'-'+company.value.id+'.csv',[['Compte','Relació',...fields.map(field=>partyText.labels[field]),...paymentCsvColumns.map(([,label])=>label)],...visible.value.flatMap(person=>person.accounts.map(account=>[account.code,accountPartyType(account)==='customer'?'Client':'Proveïdor',...fields.map(field=>account.party_profile?.[field]||(field==='name'?account.description:'')),...paymentCsvColumns.map(([key])=>account.payment_profile?.[key]??'')]))]);
}
function openForm(person=null){
 if(!can('accounting_write'))return;
 const source=person?.source||null;
 existingPerson.value='';
 form.value={source,active:source?.active!==false,profile:{...emptyPartyProfile(),...source?.profile},roles:source?[...source.roles]:section.value?.role==='all'?[]:[section.value?.role].filter(Boolean),accountPayments:(source?.accounts||[]).map(account=>({account_id:account.id,code:account.code,role:accountPartyType(account),profile:{...emptyPartyPaymentProfile(),...account.payment_profile},previous_profile:account.payment_profile||{},baseline_profile:JSON.stringify({...emptyPartyPaymentProfile(),...account.payment_profile}),sepa_mandate:{...emptySepaMandate(),...account.sepa_mandate},previous_sepa_mandate:account.sepa_mandate||{},baseline_sepa:JSON.stringify({...emptySepaMandate(),...account.sepa_mandate})})),newPayments:Object.fromEntries(['customer','supplier'].map(role=>[role,{profile:{...emptyPartyPaymentProfile(),...source?.accounts[0]?.payment_profile},sepa_mandate:emptySepaMandate()}]))};
 sourceAccount.value='';reviewed.value=false;formError.value='';requestKey=crypto.randomUUID();
}
function reusePerson(){
 const source=records.value.find(row=>row.key===existingPerson.value);if(!source)return;
 const desired=section.value?.role;openForm({source});
 if(desired&&desired!=='all'&&!form.value.roles.includes(desired))form.value.roles.push(desired);
}
function chooseSource(){const account=form.value?.source?.accounts.find(account=>String(account.id)===sourceAccount.value);if(account)form.value.profile={...emptyPartyProfile(),name:account.description,...account.party_profile};}
watch(()=>form.value,()=>reviewed.value=false,{deep:true});
async function savePerson(){
 if(formBusy.value||!can('accounting_write')||!reviewed.value)return;const version=contextVersion;formBusy.value=true;formError.value='';
 try{
  const source=form.value.source,payments=form.value.accountPayments.filter(row=>JSON.stringify(row.profile)!==row.baseline_profile||row.role==='customer'&&JSON.stringify(row.sepa_mandate)!==row.baseline_sepa).map(row=>({account_id:row.account_id,profile:row.profile,previous_profile:row.previous_profile,...(row.role==='customer'?{sepa_mandate:row.sepa_mandate,previous_sepa_mandate:row.previous_sepa_mandate}:{})}));
  for(const role of form.value.roles)if(!form.value.accountPayments.some(row=>row.role===role))payments.push({role,profile:form.value.newPayments[role].profile,...(role==='customer'?{sepa_mandate:form.value.newPayments[role].sepa_mandate}:{})});
  const result=await peopleApi(source?.id?'/'+source.id:'',{method:source?.id?'PATCH':'POST',body:{profile:form.value.profile,active:form.value.active,roles:form.value.roles,payments,version:source?.version,anchor_account_id:source?.anchor_account_id,source_hash:source?.source_hash,reviewed:reviewed.value,request_id:requestKey}});
  if(version!==contextVersion)return;form.value=null;notice.value='Persona desada. Comptes vinculats: '+result.accounts.length+'.';await load();
 }catch(cause){if(version===contextVersion)formError.value=peopleError(cause);}finally{if(version===contextVersion)formBusy.value=false;}
}
watch(()=>route.query.tipus,()=>{form.value=null;importing.value=false;search.value='';role.value='all';selected.value=null;if(section.value&&!records.value.length&&!loading.value)void load();});
watch([()=>company.value?.id,()=>user.value?.key],()=>{contextVersion++;importing.value=false;records.value=[];form.value=null;formBusy.value=false;notice.value='';selected.value=null;search.value='';role.value='all';error.value='';if(section.value)void load();},{immediate:true});
onBeforeUnmount(()=>{generation++;contextVersion++;});
</script>
<template>
 <div class="page-heading"><div><h1>Llistats{{ section?' · '+section.title:'' }}</h1><p class="muted">{{ company?.name }} · Clients i proveïdors de l’empresa.</p></div></div>
 <nav class="list-options" aria-label="Tipus de llistat"><RouterLink v-for="(option,key) in sections" :key="key" :to="{path:'/llistats',query:{tipus:key}}" class="panel list-option" :aria-current="route.query.tipus===key?'page':undefined"><strong>{{ option.title }}</strong><span class="muted">Consultar i exportar CSV</span></RouterLink><RouterLink v-for="(title,key) in documentListTitles" :key="key" :to="{path:'/llistats',query:{tipus:key}}" class="panel list-option" :aria-current="route.query.tipus===key?'page':undefined"><strong>{{ title }}</strong><span class="muted">Cercar, obrir i preparar per correu</span></RouterLink></nav>
 <DocumentLists v-if="documentKind" :key="documentKind" :kind="documentKind" />
 <template v-if="section">
 <p class="muted">Una persona pot ser client i proveïdor amb les mateixes dades fiscals i de contacte. Les fitxes antigues amb el mateix NIF es poden unificar en desar-les.</p>
 <div class="actions people-actions"><button v-if="can('accounting_write')" class="button primary" :disabled="loading" @click="openForm()">Nova persona</button><button v-if="can('accounting_write')&&section.role==='all'" class="button" :disabled="loading" @click="importing=true">Importar persones CSV</button><RouterLink v-if="section.role!=='all'" class="button" :to="{path:'/llistats',query:{tipus:'persones'}}">Importar des de Persones</RouterLink></div>
 <PeopleImportDialog v-if="importing" @close="importing=false" @imported="imported" />
 <p v-if="notice" class="success-note" role="status">{{ notice }}</p>
 <div class="filters people-filters"><label>Buscar persona<input v-model="search" type="search" placeholder="Nom, NIF, compte, telèfon o correu"></label><label v-if="section.role==='all'">Relació<select v-model="role"><option value="all">Totes les persones</option><option value="customer">Clients</option><option value="supplier">Proveïdors</option><option value="both">Clients i proveïdors alhora</option></select></label><label>Estat<select v-model="activity"><option value="all">Actius i inactius</option><option value="active">Actius</option><option value="inactive">Inactius</option></select></label><button class="button" :disabled="loading" @click="load">Actualitzar</button></div>
 <div class="actions people-actions"><span>{{ visible.length }} registres</span><button class="button" :disabled="loading||!!error||!visible.length" @click="exportPeople">Exportar {{ exportLabel }} CSV</button><button class="button" :disabled="loading||!!error||!visible.length" @click="exportAccounts">Exportar fitxes originals CSV</button></div>
 <p v-if="error" class="notice error-notice" role="alert">{{ error }}</p><p v-if="loading" role="status">Carregant persones…</p>
 <div v-else class="table-wrap panel"><table><thead><tr><th>Persona</th><th>NIF</th><th>Relació</th><th>Comptes</th><th>Telèfon</th><th>Correu electrònic</th><th>Accions</th></tr></thead><tbody><tr v-for="person in visible" :key="person.key"><td>{{ person.name }}<small v-if="person.conflicts.length" class="people-conflict">Dades diferents entre comptes. Revisa les fitxes.</small></td><td>{{ person.tax_id||'Sense NIF' }}</td><td>{{ personRole(person) }}<small v-if="person.active===false"> · Inactiu</small></td><td>{{ person.accounts.map(account=>account.code).join(' / ') }}</td><td>{{ person.fields.phone.join(' / ') }}</td><td>{{ person.fields.email.join(' / ') }}</td><td><div class="actions"><button class="button" @click="selected=person">Consultar fitxes</button><button v-if="can('accounting_write')" class="button" @click="openForm(person)">Editar persona</button></div></td></tr><tr v-if="!visible.length"><td colspan="7" class="empty-cell">No hi ha persones amb aquests filtres.</td></tr></tbody></table></div>
 <FormDialog v-if="form" :title="form.source?'Editar persona':'Nova persona'" :busy="formBusy" @close="form=null">
  <p v-if="formError" class="notice error-notice" role="alert">{{ formError }}</p>
  <p v-if="form.source?.accounts.length" class="notice">Les dades fiscals i de contacte s’aplicaran a tots aquests comptes: {{ form.source.accounts.map(account=>account.code).join(', ') }}. Les condicions i els mandats es poden editar per compte; els que no modifiquis es conserven.</p>
  <form @submit.prevent="savePerson"><fieldset :disabled="formBusy" class="person-editor-fields">
   <label v-if="form.source?.conflicts.length">Hi ha dades diferents. Pots partir d’una fitxa existent<select v-model="sourceAccount" @change="chooseSource"><option value="">Proposta amb les dades disponibles</option><option v-for="account in form.source.accounts" :key="account.id" :value="String(account.id)">{{ account.code }} &middot; {{ account.description }}</option></select></label>
   <label v-if="!form.source">Utilitzar una persona existent<select v-model="existingPerson" @change="reusePerson"><option value="">Crear una persona nova</option><option v-for="person in records" :key="person.key" :value="person.key">{{ person.profile.name }} · {{ person.profile.tax_id||'Sense NIF' }}{{ person.active===false?' · Inactiu':'' }}</option></select></label>
   <PartyProfileFields v-model="form.profile" />
   <label class="person-review"><input v-model="form.active" type="checkbox">Persona activa</label>
   <div class="person-roles"><label><input v-model="form.roles" type="checkbox" value="customer" :disabled="form.source?.roles.includes('customer')">Client</label><label><input v-model="form.roles" type="checkbox" value="supplier" :disabled="form.source?.roles.includes('supplier')">Proveïdor</label></div><p class="muted">Les relacions noves crearan el subcompte corresponent. Les relacions amb comptes existents es conserven.</p>
   <section v-for="payment in form.accountPayments" :key="payment.account_id" :aria-label="'Condicions del compte '+payment.code"><h3>{{ payment.code }} · {{ payment.role==='customer'?'Client':'Proveïdor' }}</h3><PartyPaymentFields v-model="payment.profile" /><SepaMandateFields v-if="payment.role==='customer'" v-model="payment.sepa_mandate" /></section>
   <template v-for="role in form.roles" :key="role"><section v-if="!form.accountPayments.some(row=>row.role===role)" :aria-label="role==='customer'?'Condicions de client':'Condicions de proveïdor'"><h3>{{ role==='customer'?'Nou compte de client':'Nou compte de proveïdor' }}</h3><PartyPaymentFields v-model="form.newPayments[role].profile" /><SepaMandateFields v-if="role==='customer'" v-model="form.newPayments[role].sepa_mandate" /></section></template>
   <label class="person-review"><input v-model="reviewed" name="person_reviewed" type="checkbox">He revisat les dades i els comptes que s’actualitzaran.</label>
  </fieldset><div class="actions"><button class="button primary" :disabled="formBusy||!reviewed">Desar persona</button><button type="button" class="button" :disabled="formBusy" @click="form=null">Cancel·lar</button></div></form>
 </FormDialog>
 <FormDialog v-if="selected" :title="selected.name" @close="selected=null"><p v-if="selected.conflicts.length" class="notice">Les fitxes tenen dades diferents. Es conserven els valors originals de cada compte.</p><section v-for="account in selected.accounts" :key="account.id" class="people-profile"><h3>{{ account.code }} · {{ account.description }}</h3><dl><template v-for="field in Object.keys(partyProfileFields)" :key="field"><template v-if="account.party_profile?.[field]"><dt>{{ partyText.labels[field] }}</dt><dd>{{ account.party_profile[field] }}</dd></template></template></dl><dl v-if="account.payment_profile"><template v-for="[key,label] in paymentCsvColumns" :key="key"><dt>{{ label }}</dt><dd>{{ account.payment_profile[key]??'' }}</dd></template></dl></section></FormDialog>
 </template>
</template>
<style scoped>
.list-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:14px;margin:18px 0}.list-option{padding:18px;text-decoration:none;color:inherit;display:grid;gap:8px}.list-option[aria-current=page]{outline:2px solid var(--primary)}.person-editor-fields{border:0;padding:0;margin:0;min-width:0}.person-roles,.person-roles label,.person-review{display:flex;align-items:center;gap:10px}.person-roles{margin:14px 0;flex-wrap:wrap}.person-roles input,.person-review input{min-height:0;width:auto}.person-review{margin:16px 0}.people-filters{gap:12px;margin:18px 0}.people-filters input{min-width:240px}.people-actions{margin:14px 0;flex-wrap:wrap}.people-conflict{display:block;color:#8a5a14;margin-top:6px}.people-profile{margin:16px 0}.people-profile h3{margin-bottom:12px}.people-profile dd{overflow-wrap:anywhere}
</style>
