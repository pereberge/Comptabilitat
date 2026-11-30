<script setup>
import {ref,onBeforeUnmount} from 'vue';
import {api} from '../services/accounting.js';
const emit=defineEmits(['selected']);
const query=ref(''),rows=ref([]),loading=ref(false),error=ref(''),searched=ref(false);let timer,ticket=0,alive=true;
function search(){clearTimeout(timer);const version=++ticket,text=query.value.trim();rows.value=[];error.value='';searched.value=false;loading.value=false;if(text.length<2)return;loading.value=true;timer=setTimeout(async()=>{try{const result=await api('/general-tables/postal-codes?'+new URLSearchParams({search:text}));if(alive&&version===ticket){rows.value=result;searched.value=true;}}catch{if(alive&&version===ticket)error.value='No s’han pogut cercar les poblacions. Pots completar els camps manualment.';}finally{if(alive&&version===ticket)loading.value=false;}},250);}
function choose(row){emit('selected',row);query.value='';rows.value=[];searched.value=false;ticket++;}
onBeforeUnmount(()=>{alive=false;ticket++;clearTimeout(timer);});
</script>
<template><details class="postal-lookup"><summary>Cercar població o codi postal</summary><label>Buscar població o codi postal<input v-model="query" name="postal_lookup" type="search" maxlength="100" placeholder="Codi postal o nom de població" @input="search"></label><p v-if="loading" role="status">Cercant…</p><p v-if="error" role="status" class="muted">{{ error }}</p><p v-if="searched&&!rows.length" class="muted">No hi ha coincidències. Pots escriure les dades manualment.</p><ul v-if="rows.length"><li v-for="row in rows" :key="row.id"><button type="button" class="button" @click="choose(row)">{{ row.postal_code }} · {{ row.city }} · {{ row.province }} · {{ row.country }}</button></li></ul></details></template>
<style scoped>.postal-lookup{grid-column:1/-1;margin:8px 0}.postal-lookup summary{cursor:pointer;margin-bottom:10px}.postal-lookup ul{list-style:none;padding:0;max-height:220px;overflow:auto}.postal-lookup li{margin:6px 0}.postal-lookup button{text-align:left;white-space:normal}</style>
