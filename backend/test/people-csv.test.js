import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePeopleCsv,peopleCsvHeaders} from '../../shared/people-csv.js';
import {buildCsv} from '../../frontend/src/services/report-format.js';
import {peopleFromAccounts,peopleCsvRows} from '../../frontend/src/services/people-list.js';
test('CSV preserves every fiscal field, IBAN and distinct customer/supplier payment terms',()=>{
 const values={name:'Empresa; "Prova"',tax_id:'b-12345674',roles:'Client i proveïdor',address:'Carrer 1',postal_code:'08001',city:'Barcelona',province:'Barcelona',country:'Espanya',contact_person:'Anna',phone:'934111222',email:'a@example.test',iban:'ES91 2100 0418 4502 0005 1332',payment_method:'transfer',due_days:'45',installments:'2',interval_months:'2',payment_day:'15',supplier_due_days:'60',supplier_payment_method:'direct_debit'};
 const rows=parsePeopleCsv(buildCsv([peopleCsvHeaders.map(([,label])=>label),peopleCsvHeaders.map(([key])=>values[key]||'')]));assert.equal(rows[0].error,undefined);const row=rows[0];assert.equal(row.profile.name,values.name);assert.equal(row.profile.postal_code,'08001');assert.equal(row.profile.tax_id,'B12345674');assert.equal(row.payments.customer.iban,'ES9121000418450200051332');assert.equal(row.payments.customer.due_days,45);assert.equal(row.payments.supplier.due_days,60);assert.equal(row.payments.supplier.payment_method,'direct_debit');assert.equal(row.payments.customer.installments,2);
});
test('CSV rejects unknown or duplicate headers, malformed rows and excessive files',()=>{
 for(const csv of ['Nom;Relació;Camp desconegut\nPersona;Client;x','Nom;Relació;Nom\nPersona;Client;x','Nom;Relació\n"Unclosed;Client','Nom\nPerson'])assert.throws(()=>parsePeopleCsv(csv));
 assert.throws(()=>parsePeopleCsv('a'.repeat(500001)));assert.throws(()=>parsePeopleCsv('name;roles\n'+Array(2001).fill('Person;Persona').join('\n')));
 assert.equal(parsePeopleCsv('name;roles\nPerson;customer;extra')[0].error,'PEOPLE_CSV_INVALID');
});
test('CSV reports invalid IBAN, email, roles, duplicate identity and payment ranges per row',()=>{
 assert.equal(parsePeopleCsv('name;roles;iban\nPerson;Client;ES1234')[0].error,'INVALID_IBAN');assert.equal(parsePeopleCsv('name;roles;email\nPerson;Client;invalid')[0].error,'INVALID_PARTY_EMAIL');assert.equal(parsePeopleCsv('name;roles;due_days\nPerson;Client;-1')[0].error,'INVALID_PARTY_PAYMENT');assert.equal(parsePeopleCsv('name;roles;iban\nPerson;Persona;ES9121000418450200051332')[0].error,'PEOPLE_CSV_PAYMENT_ROLE');assert.equal(parsePeopleCsv('name;roles;tax_id\nOne;Client;B12345674\nTwo;Proveïdor;b-12345674')[1].error,'PERSON_DUPLICATE');
});
test('comma and tab separated UTF8 rows accept literal quoted values and empty optional fields',()=>{
 for(const separator of [',','\t']){const row=parsePeopleCsv(['name','roles','phone'].join(separator)+'\n'+['"Client, Anna"','customer','"+34 111"'].join(separator))[0];assert.equal(row.profile.name,'Client, Anna');assert.equal(row.profile.phone,'+34 111');assert.equal(row.payments.customer.due_days,30);}
});
test('directory exports retain IBAN and independent payment data for each role',()=>{
 const accounts=[{id:1,kind:'subaccount',code:'43000001',party_profile:{name:'Client',tax_id:'B12345674'},payment_profile:{iban:'ES9121000418450200051332',payment_method:'transfer',due_days:15}},{id:2,kind:'subaccount',code:'40000001',party_profile:{name:'Client',tax_id:'B12345674'},payment_profile:{payment_method:'cash',due_days:0}}];
 const [headers,values]=peopleCsvRows(peopleFromAccounts(accounts));assert.equal(values[headers.indexOf('Client · Compte bancari IBAN')],'ES9121000418450200051332');assert.equal(values[headers.indexOf('Proveïdor · Tipus de pagament')],'cash');assert.equal(values[headers.indexOf('Proveïdor · Dies de venciment')],'0');
});
test('CSV preserves catalog codes and descriptions alongside actual payment routing and due days',()=>{
 const row=parsePeopleCsv('name;roles;payment_method;due_days;payment_code;payment_description;term_code;term_description\nPerson;Client;direct_debit;45;BANK;Bank debit;45D;Forty-five days')[0];assert.equal(row.error,undefined);assert.equal(row.payments.customer.payment_code,'BANK');assert.equal(row.payments.customer.payment_method,'direct_debit');assert.equal(row.payments.customer.term_code,'45D');assert.equal(row.payments.customer.due_days,45);
});

test('people exchange preserves inactive people and accepts full 2000-row batches',()=>{
 for(const [value,active] of [['No',false],['0',false],['Sí',true],['1',true],['',true]])assert.equal(parsePeopleCsv('name;roles;active\nPerson;Persona;'+value)[0].active,active);
 assert.equal(parsePeopleCsv('name;roles;active\nPerson;Persona;maybe')[0].error,'PERSON_ACTIVE');
 assert.equal(parsePeopleCsv('name;roles\n'+Array(2000).fill('Person;Persona').join('\n')).length,2000);
});
