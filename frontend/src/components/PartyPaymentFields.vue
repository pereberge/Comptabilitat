<script setup>
import {partyPaymentText as p} from '../locales/party-payments.js';
import {onMounted,onBeforeUnmount,ref} from 'vue';
import {generalOptions} from '../services/general-options.js';
const profile=defineModel({type:Object,required:true});
const methods=ref([]),terms=ref([]),catalogError=ref('');let alive=true;
onMounted(async()=>{const results=await Promise.allSettled([generalOptions('payment-methods'),generalOptions('payment-terms')]);if(!alive)return;if(results[0].status==='fulfilled')methods.value=results[0].value;if(results[1].status==='fulfilled')terms.value=results[1].value;if(results.some(result=>result.status==='rejected'))catalogError.value='No s’han pogut carregar totes les taules. Pots introduir les condicions manualment.';});
onBeforeUnmount(()=>{alive=false;});
function clearMethod(){delete profile.value.payment_code;delete profile.value.payment_description;}
function clearTerm(){delete profile.value.term_code;delete profile.value.term_description;}
function chooseMethod(event){const code=event.target.value;if(code==='saved')return;clearMethod();const row=methods.value.find(row=>row.code===code);if(row){profile.value.payment_code=row.code;profile.value.payment_description=row.description;profile.value.payment_method=row.method||(['transfer','direct_debit','cash','card','other'].includes(row.code.toLowerCase())?row.code.toLowerCase():'other');}}
function chooseTerm(event){const code=event.target.value;if(code==='saved')return;clearTerm();const row=terms.value.find(row=>row.code===code);if(row){profile.value.term_code=row.code;profile.value.term_description=row.description;profile.value.due_days=row.days;}}
</script>
<template><section class="party-payment-fields"><h3>{{ p.title }}</h3><p class="muted">{{ p.help }}</p><div class="form-grid">
 <p v-if="catalogError" class="muted" role="status">{{ catalogError }}</p>
 <label>Tipus de pagament de la taula<select :value="profile.payment_code?'saved':''" name="party_payment_code" @change="chooseMethod"><option value="">Sense tipus de taula</option><option v-if="profile.payment_code" value="saved">{{ profile.payment_code }} · {{ profile.payment_description }} (desat)</option><option v-for="row in methods" :key="row.id" :value="row.code">{{ row.code }} · {{ row.description }}</option></select></label>
 <label>Venciment de la taula<select :value="profile.term_code?'saved':''" name="party_term_code" @change="chooseTerm"><option value="">Dies manuals</option><option v-if="profile.term_code" value="saved">{{ profile.term_code }} · {{ profile.term_description }} ({{ profile.due_days }} dies desats)</option><option v-for="row in terms" :key="row.id" :value="row.code">{{ row.code }} · {{ row.days }} dies · {{ row.description }}</option></select></label>
 <label>{{ p.paymentMethod }}<select v-model="profile.payment_method" name="party_payment_method" @change="clearMethod"><option value="">{{ p.companyMethod }}</option><option v-for="(label,key) in p.methods" :key="key" :value="key">{{ label }}</option></select></label>
 <label>{{ p.dueDays }}<input v-model.number="profile.due_days" name="party_due_days" type="number" min="0" max="3650" required @input="clearTerm"></label>
 <label>{{ p.installments }}<input v-model.number="profile.installments" name="party_installments" type="number" min="1" max="60" required></label>
 <label>{{ p.intervalMonths }}<input v-model.number="profile.interval_months" name="party_interval_months" type="number" min="1" max="12" required></label>
 <label>{{ p.paymentDay }}<select v-model.number="profile.payment_day" name="party_payment_day"><option :value="0">{{ p.noFixedDay }}</option><option v-for="day in 31" :key="day" :value="day">{{ day }}</option></select></label>
 <label>{{ p.iban }}<input v-model="profile.iban" name="party_iban" maxlength="42" autocomplete="off" placeholder="ES…"></label>
 </div></section></template>
<style scoped>.party-payment-fields{border-top:1px solid #dce3ec;margin-top:20px;padding-top:14px}.party-payment-fields .muted{margin:8px 0 16px}.party-payment-fields input,.party-payment-fields select{width:100%;min-width:0}</style>
