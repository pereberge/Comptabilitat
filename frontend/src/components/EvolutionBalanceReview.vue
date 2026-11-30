<script setup>
import {computed} from 'vue';
import {reportMoney as money} from '../services/report-format.js';
const props=defineProps({review:{type:Object,required:true},year:{type:String,required:true}});
const labels={
 UNUSUAL_SIGN:'Saldo con signo poco habitual para su partida del balance. Revisar su naturaleza; no implica necesariamente un error.',
 PGC_DETAIL_REQUIRED:'Esta cuenta necesita un desglose adicional para clasificarla en el balance.',
 UNBALANCED_JOURNAL:'La suma de los saldos del diario no es cero.',
 OPENING_NOT_VERIFIABLE:'No se ha podido verificar el asiento de apertura.',
 OPENING_MAY_BE_MISSING:'Puede faltar el asiento de apertura.',
 UNCLASSIFIED_ACCOUNT:'Cuenta sin clasificación única en el modelo de balance.',
 DIRECT_EQUITY_REQUIRES_ALLOCATION:'Cuenta de los grupos 8/9 pendiente de asignación al patrimonio neto.',
 DUPLICATE_ACCOUNT:'Cuenta repetida en los datos del balance.',
};
const causes=computed(()=>[
 ...props.review.diagnostic.warnings.map(item=>({...item,text:labels[item.code]||'Comprobación pendiente: '+item.code})),
 ...props.review.diagnostic.unclassified.map(account=>({account,text:labels[account.reason]||account.reason})),
 ...(!props.review.checks.no_double_count?[{text:'Existen cuentas repetidas en los datos del balance.'}]:[]),
 ...(!props.review.checks.result_reconciled?[{text:'El resultado no coincide con la suma de la cuenta 129 y los ingresos y gastos pendientes de regularizar.'}]:[]),
]);
</script>
<template>
 <details class="balance-review">
  <summary :aria-label="'Ver detalle del balance de '+year">Revisar balance · Ver detalle ({{ causes.length+(!review.checks.balanced?1:0) }})</summary>
  <div class="balance-review-content">
   <strong>Balance de {{ year }}</strong>
   <p>Activo: {{ money(review.totals.assets) }} €<br>Patrimonio neto y pasivo: {{ money(review.totals.equity_liabilities) }} €</p>
   <p v-if="!review.checks.balanced">El balance no cuadra. Diferencia activo − patrimonio neto y pasivo: <strong>{{ money(review.totals.difference) }} €</strong>.</p>
   <ul v-if="causes.length"><li v-for="(cause,index) in causes" :key="index">
    <template v-if="cause.account"><strong>{{ cause.account.code }} · {{ cause.account.description }}</strong><br>Saldo deudor − acreedor: {{ money(cause.account.signed_balance) }} €.<br></template>
    {{ cause.text }}<template v-if="cause.amount!=null"> Diferencia: {{ money(cause.amount) }} €.</template>
   </li></ul>
   <p>Comprobación a la fecha indicada, antes del asiento de cierre. Este detalle no modifica la contabilidad.</p>
  </div>
 </details>
</template>
<style scoped>
.balance-review{margin-top:5px}.balance-review summary{color:#8c5d17;cursor:pointer;text-decoration:underline}.balance-review-content{min-width:260px;max-width:480px;padding:12px;background:#fff9ec;border:1px solid #ead5ad;border-radius:6px;margin-top:8px;white-space:normal;line-height:1.6}.balance-review-content p{margin:8px 0}.balance-review-content ul{padding-left:18px}.balance-review-content li{margin:10px 0}
</style>
