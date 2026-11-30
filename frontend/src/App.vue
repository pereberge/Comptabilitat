<script setup>
import {companyHasDeliveryNotes,companyHasTickets} from '../../shared/company-sales-features.js';
import { useRoute,useRouter } from 'vue-router';
import { onMounted, ref, watch } from 'vue';
import { es } from './locales/es.js';
import {useAccess} from './composables/access.js';
import UserSwitch from './components/UserSwitch.vue';
import LoginView from './components/LoginView.vue';
import './assets/access.css';
import { useContext } from './composables/context.js';
import {workspace} from './services/workspace-state.js';
import { companyTheme } from './services/company-theme.js';
import {companyHasCapability} from '../../shared/company-formats.js';
import {companyHasPayroll} from '../../shared/payroll-agreements.js';
import AppIcon from './components/AppIcon.vue';
import StatusBadge from './components/StatusBadge.vue';
import './assets/companies.css';
import './assets/exercises.css';
import './assets/treasury.css';
import './assets/documentation.css';
import './assets/data-backup.css';
import './assets/verifactu.css';
const { company, companies, error, exercises, selectedId, selectedExercise, loading, refresh, clear,selectCompany,selectExercise } = useContext();
const {user,loading:accessLoading,error:accessError,revision,refresh:refreshAccess,can}=useAccess();
const menuOpen = ref(false);
const openNavGroup=ref(null);
function toggleNavGroup(group){openNavGroup.value=openNavGroup.value===group?null:group;}
const route = useRoute(),router=useRouter(),restoringWorkspace=ref(false);
let workspaceGeneration=0,workspaceOpened=false;
watch(() => company.value?.id, id => {
  for (const [key, value] of Object.entries(companyTheme(id))) document.documentElement.style.setProperty(key, value);
}, { immediate: true });
onMounted(refreshAccess);
watch([()=>user.value?.key,revision],async([key],previous)=>{
 const ticket=++workspaceGeneration;menuOpen.value=false;restoringWorkspace.value=true;
 clear({forget:!!previous?.[0]&&key!==previous[0]});const saved=workspace.activate(key);
 if(!key){restoringWorkspace.value=false;return;}
 try{
  await router.isReady();if(ticket!==workspaceGeneration)return;
  const changedUser=previous?.[0]&&key!==previous[0];
  const returningLogin=workspaceOpened&&!previous?.[0];workspaceOpened=true;
  if(route.fullPath==='/'||changedUser||returningLogin){
   const destination=saved.route||'/',target=router.resolve(destination);
   if(target.matched.length&&target.name!=='notFound')await router.replace(destination);
  }
  if(ticket!==workspaceGeneration)return;
  const query=route.query,requested=typeof query.company_id==='string'&&/^[1-9]\d*$/.test(query.company_id)?query.company_id:undefined;
  await refresh(requested,{exerciseId:requested&&typeof query.exercise_id==='string'?query.exercise_id:''});
 }finally{if(ticket===workspaceGeneration){restoringWorkspace.value=false;rememberWorkspace();}}
},{immediate:true});
function rememberWorkspace(){
 if(!user.value||restoringWorkspace.value||loading.value||!company.value||!selectedId.value||route.name==='notFound')return;
 const query=route.query,stale=query.company_id&&query.company_id!==String(company.value.id)||query.exercise_id&&query.exercise_id!==selectedId.value;
 workspace.remember({company_id:String(company.value.id),exercise_id:selectedId.value,route:stale?route.path:route.fullPath});
 if(stale)void router.replace({path:route.path,hash:route.hash});
}
watch([()=>route.fullPath,()=>company.value?.id,selectedId,loading],rememberWorkspace,{flush:'post'});
watch([()=>route.name,()=>company.value?.payroll_agreement,loading,restoringWorkspace],()=>{
 if(!loading.value&&!restoringWorkspace.value&&company.value&&route.name==='payroll'&&!companyHasPayroll(company.value))void router.replace('/');
},{flush:'post'});
function switchCompany(id) {
  if (loading.value) return;
  menuOpen.value = false;
  if (String(company.value?.id) !== String(id)) void selectCompany(String(id));
}
function changeCompany(event) { switchCompany(event.target.value); }
</script>
<template>
  <div v-if="accessLoading" class="login-page" role="status">Comprovant la sessió…</div>
  <LoginView v-else-if="!user" />
  <template v-else>
  <a class="skip-link" href="#main">{{ es.skip }}</a>
  <button v-if="menuOpen" class="scrim" :aria-label="es.closeMenu" @click="menuOpen = false"></button>
  <aside id="sidebar" class="sidebar" :class="{ 'is-open': menuOpen }" @keydown.esc="menuOpen = false">
    <div class="brand"><span class="brand-mark"><AppIcon name="book" /></span><div><strong>{{ es.app }}</strong><small>{{ es.tagline }}</small></div></div>
    <nav class="sidebar-sections" :class="{'has-open-group':openNavGroup!==null}" :aria-label="es.navigation">
     <section class="sidebar-section" style="--section-row:1" aria-labelledby="nav-home-title">
      <button id="nav-home-title" type="button" class="sidebar-section-title" :aria-expanded="openNavGroup==='home'" aria-controls="nav-home-links" @click="toggleNavGroup('home')">Inici<span aria-hidden="true">{{ openNavGroup==='home'?'▾':'▸' }}</span></button>
      <div v-show="openNavGroup==='home'" id="nav-home-links" class="sidebar-section-links">
      <RouterLink class="nav-item" to="/" @click="menuOpen = false"><AppIcon name="home" />{{ es.home }}</RouterLink>
      <RouterLink class="nav-item" to="/ejercicios" @click="menuOpen = false"><AppIcon name="calendar" />{{ es.exercises }}</RouterLink>
      <RouterLink v-if="companyHasCapability(company,'pig_production')" class="nav-item" to="/granjas" @click="menuOpen=false"><AppIcon name="building" />Gestión de granjas</RouterLink>
      </div>
     </section>
     <section class="sidebar-section" style="--section-row:2" aria-labelledby="nav-invoicing-title">
      <button id="nav-invoicing-title" type="button" class="sidebar-section-title" :aria-expanded="openNavGroup==='invoicing'" aria-controls="nav-invoicing-links" @click="toggleNavGroup('invoicing')">Facturació<span aria-hidden="true">{{ openNavGroup==='invoicing'?'▾':'▸' }}</span></button>
      <div v-show="openNavGroup==='invoicing'" id="nav-invoicing-links" class="sidebar-section-links">
      <RouterLink class="nav-item" to="/articles" @click="menuOpen=false"><AppIcon name="list" />Articles</RouterLink>
      <div class="sidebar-subgroup" role="group" aria-labelledby="nav-purchases-title">
       <h3 id="nav-purchases-title" class="sidebar-subgroup-title">Compres</h3>
       <RouterLink class="nav-item" :class="{'router-link-exact-active':route.name==='invoices'&&route.query.direction==='received'}" active-class="" exact-active-class="" :to="{path:'/facturas',query:{direction:'received'}}" @click="menuOpen=false"><AppIcon name="list" />Factura simple</RouterLink>
       <RouterLink v-if="can('purchases_read')&&companyHasDeliveryNotes(company)" class="nav-item" :to="{path:'/compras',query:{tab:'receipts'}}" @click="menuOpen=false"><AppIcon name="book" />Albarans</RouterLink>
      </div>
      <div class="sidebar-subgroup" role="group" aria-labelledby="nav-sales-title">
       <h3 id="nav-sales-title" class="sidebar-subgroup-title">Vendes</h3>
       <RouterLink class="nav-item" :class="{'router-link-exact-active':route.name==='invoices'&&route.query.direction==='issued'}" active-class="" exact-active-class="" :to="{path:'/facturas',query:{direction:'issued'}}" @click="menuOpen=false"><AppIcon name="list" />Factura simple</RouterLink>
       <RouterLink v-if="companyHasTickets(company)" class="nav-item" to="/tiquets-venda" @click="menuOpen=false"><AppIcon name="list" />Tiquets</RouterLink>
       <RouterLink v-if="companyHasDeliveryNotes(company)" class="nav-item" to="/albarans-venda" @click="menuOpen=false"><AppIcon name="book" />Albarans</RouterLink>
      </div>
      <RouterLink class="nav-item" to="/verifactu" @click="menuOpen=false"><AppIcon name="check" />VERI*FACTU</RouterLink>
      <RouterLink class="nav-item" :class="{'router-link-active':route.name==='bankRemittances','router-link-exact-active':route.name==='bankRemittances'}" to="/cartera" @click="menuOpen=false"><AppIcon name="calendar" />{{ es.portfolio }}</RouterLink>
      </div>
     </section>
     <section class="sidebar-section" style="--section-row:3" aria-labelledby="nav-accounting-title">
      <button id="nav-accounting-title" type="button" class="sidebar-section-title" :aria-expanded="openNavGroup==='accounting'" aria-controls="nav-accounting-links" @click="toggleNavGroup('accounting')">Comptabilitat<span aria-hidden="true">{{ openNavGroup==='accounting'?'▾':'▸' }}</span></button>
      <div v-show="openNavGroup==='accounting'" id="nav-accounting-links" class="sidebar-section-links">
      <RouterLink class="nav-item" to="/cuentas" @click="menuOpen=false"><AppIcon name="list" />{{ es.accounts }}</RouterLink>
      <RouterLink class="nav-item" to="/asientos" @click="menuOpen=false"><AppIcon name="book" />{{ es.entries }}</RouterLink>
      <RouterLink v-if="companyHasPayroll(company)" class="nav-item" to="/nominas" @click="menuOpen=false"><AppIcon name="book" />{{ es.payroll }}</RouterLink>
      <RouterLink class="nav-item" :class="{'router-link-exact-active':['corporateTax','installmentTax'].includes(route.name)}" to="/hacienda" @click="menuOpen=false"><AppIcon name="building" />{{ es.tax }}</RouterLink>
      <RouterLink class="nav-item" to="/conciliacion-bancaria" @click="menuOpen=false"><AppIcon name="check" />{{ es.bankReconciliation }}</RouterLink>
      <RouterLink class="nav-item" to="/mayor" @click="menuOpen=false"><AppIcon name="book" />{{ es.ledger }}</RouterLink>
      <RouterLink class="nav-item" to="/sumas-saldos" @click="menuOpen=false"><AppIcon name="list" />{{ es.trialBalance }}</RouterLink>
      <RouterLink class="nav-item" to="/balance-situacion" @click="menuOpen=false"><AppIcon name="list" />{{ es.balanceSheet }}</RouterLink>
      <RouterLink class="nav-item" to="/perdidas-ganancias" @click="menuOpen=false"><AppIcon name="list" />{{ es.profitLoss }}</RouterLink>
      </div>
     </section>
     <section class="sidebar-section" style="--section-row:4" aria-labelledby="nav-utilities-title">
      <button id="nav-utilities-title" type="button" class="sidebar-section-title" :aria-expanded="openNavGroup==='utilities'" aria-controls="nav-utilities-links" @click="toggleNavGroup('utilities')">Utilitats<span aria-hidden="true">{{ openNavGroup==='utilities'?'▾':'▸' }}</span></button>
      <div v-show="openNavGroup==='utilities'" id="nav-utilities-links" class="sidebar-section-links">
      <RouterLink class="nav-item" to="/tablas-generales" @click="menuOpen=false"><AppIcon name="list" />Taules</RouterLink>
      <RouterLink class="nav-item" to="/pressupostos" @click="menuOpen=false"><AppIcon name="list" />Pressupostos</RouterLink>
      <RouterLink class="nav-item" to="/llistats" @click="menuOpen=false"><AppIcon name="list" />Llistats</RouterLink>
      <RouterLink class="nav-item" to="/documentacion" @click="menuOpen=false"><AppIcon name="book" />{{ es.documentation }}</RouterLink>
      <RouterLink v-if="can('users_manage')" class="nav-item" to="/usuarios" @click="menuOpen=false"><AppIcon name="list" />Usuaris</RouterLink>
      </div>
     </section>
    </nav>
    <div class="sidebar-footer"><span class="local-dot"></span>{{ es.local }}<small>{{ es.version }}</small></div>
  </aside>
  <div class="app-shell">
    <header class="topbar">
      <button class="menu-toggle button" :aria-label="es.menu" :aria-expanded="menuOpen" aria-controls="sidebar" @click="menuOpen = !menuOpen"><AppIcon name="menu" /></button>
      <span class="topbar-title">{{ es.app }} <span>/ {{ es[route.name] || es.home }}</span></span>
      <div class="context-pickers">
      <div class="exercise-picker company-picker">
        <img v-if="company?.logo_url" class="company-picker-logo" :src="company.logo_url" alt=""><AppIcon v-else name="building" /><label for="company">{{ es.company }}</label>
        <select id="company" :value="company?.id || ''" :disabled="loading || !companies.length" @change="changeCompany">
          <option v-if="!company" value="">{{ loading ? es.loading : es.noCompany }}</option>
          <option v-for="item in companies" :key="item.id" :value="item.id">{{ item.name }}</option>
        </select>
      </div>
      <div class="exercise-picker">
        <AppIcon name="calendar" /><label for="exercise">{{ es.exercise }}</label>
        <select id="exercise" :value="selectedId" :disabled="loading || !exercises.length" @change="selectExercise($event.target.value)">
          <option v-if="!exercises.length" value="">{{ loading ? es.loading : es.noExercise }}</option>
          <option v-for="exercise in exercises" :key="exercise.id" :value="String(exercise.id)">{{ exercise.name }}</option>
        </select>
        <StatusBadge v-if="selectedExercise" :status="selectedExercise.status" />
      </div>
      </div>
      <div class="topbar-user-controls"><RouterLink v-if="user?.role==='master'" class="button master-evolution-link" to="/evolucion-empresas">{{ es.companyEvolution }}</RouterLink><UserSwitch /></div>
    </header>
    <main id="main" tabindex="-1">
      <p v-if="loading || accessLoading || restoringWorkspace" role="status">{{ es.loading }}</p>
      <div v-else-if="error && route.name !== 'companies'" class="notice error-notice" role="alert">{{ es.errors[error] || es.unavailable }}<button class="button" @click="refresh">{{ es.retry }}</button></div>
      <div v-else-if="accessError" class="notice error-notice" role="alert">{{ accessError }}<button class="button" @click="refreshAccess">{{ es.retry }}</button></div>
      <template v-else-if="user && (company || route.name === 'companies' || route.name === 'users')">
        <p v-if="!can('accounting_write')" class="notice access-readonly">Tu usuario tiene desactivada la edición contable. Puedes consultar los datos y los informes.</p>
        <RouterView :key="(company?.id || 'companies') + ':' + revision" />
      </template>
      <section v-else class="panel no-company-access"><h1>Cap empresa assignada</h1><p>Demana al màster que t’assigni les empreses amb què pots treballar.</p><RouterLink v-if="can('companies_manage')" class="button primary" to="/empresas">Crear o gestionar empreses</RouterLink></section>
    </main>
    <footer class="page-footer"><span>{{ company?.name || es.app }}</span><span>{{ es.version }}</span></footer>
  </div>
  </template>
</template>
<style scoped>
.sidebar .brand,.sidebar-footer{flex-shrink:0}
.sidebar nav.sidebar-sections{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:repeat(4,minmax(0,1fr));flex:1;min-height:0;overflow:hidden;padding:0 10px}
.sidebar nav.sidebar-sections.has-open-group{grid-template-rows:repeat(4,auto) minmax(0,1fr)}
.sidebar-section{display:contents}
.sidebar-section-title{grid-column:1;grid-row:var(--section-row);display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:0;margin:0;padding:16px 12px;border:0;border-bottom:1px solid var(--primary-border);background:transparent;text-align:left;font-size:15px;font-weight:700;letter-spacing:.5px;color:var(--primary)}
.sidebar-section-title:hover,.sidebar-section-title[aria-expanded=true]{background:var(--primary-soft)}
.sidebar-section-title:focus-visible{outline:2px solid var(--primary-focus);outline-offset:-3px}
.has-open-group .sidebar-section-title{grid-row:auto;padding:10px 12px;font-size:12px}
.has-open-group .sidebar-section-title[aria-expanded=true]{grid-row:4}
.sidebar-section-links{grid-column:1;grid-row:5;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-gutter:stable;padding-top:12px}
.sidebar-section-links .nav-item{gap:9px;padding:6px 10px;margin-bottom:2px;font-size:12px;line-height:1.35}
.sidebar-section-links .nav-item svg{width:17px;height:17px}
.sidebar-subgroup{margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid var(--primary-border)}
.sidebar-subgroup-title{margin:0;padding:5px 10px;font-size:13px;color:var(--primary)}
.sidebar-subgroup .nav-item{margin-left:8px}
@media(max-height:600px){.sidebar .brand{padding:12px 18px}.sidebar-footer{padding:10px 18px}.has-open-group .sidebar-section-title{padding:7px 12px}}
</style>
