<script setup>
import {generalTables as t} from '../locales/general-tables.js';
import {generalCatalogs} from '../../../shared/general-tables.js';
</script>
<template>
 <div class="page-heading"><div><h1>{{ t.title }}</h1><p class="muted">{{ t.intro }}</p></div><RouterLink class="button" to="/">Inicio</RouterLink></div>
 <div class="general-table-grid"><section v-for="(catalog,kind) in generalCatalogs" :key="kind" class="panel general-table-folder"><h2>{{ catalog.title }}</h2><p class="muted">{{ catalog.fields.map(field=>field.label).join(' · ') }}</p><RouterLink class="button" :to="'/tablas-generales/'+kind">Obrir {{ catalog.title.toLocaleLowerCase('ca') }}</RouterLink></section><section class="panel general-table-folder"><h2>Bancs</h2><p class="muted">Entitats bancàries i codis SWIFT / BIC.</p><RouterLink class="button" to="/tablas-generales/bancos">Obrir bancs</RouterLink></section></div>
</template>
<style scoped>.general-table-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px}.general-table-folder{padding:24px}.general-table-folder h2{font-size:18px}.general-table-folder p{margin:12px 0}</style>
