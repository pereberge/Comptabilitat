import test from 'node:test';
import assert from 'node:assert/strict';
import {counterpartSuggestions} from '../../frontend/src/services/counterpart-suggestions.js';
const accounts=[{id:1,code:'57200011',description:'BBVA',reconciliation_balance:'-1547.49'},{id:2,code:'47500000',description:'HP CREDITORA',reconciliation_balance:'-1547.49'},{id:3,code:'41000001',description:'SERVEIS',reconciliation_balance:'1547.49'},{id:4,code:'47500001',description:'HP RETENCIONS',reconciliation_balance:null}];
test('tax payment suggests tax accounts and compensating exact balance without selecting the bank or the opposite sign',()=>{
 const rows=counterpartSuggestions(accounts,{amount:'-1547.49',concept:'CARGO POR PAGO DE IMPUESTOS - TRIBUTOS'},null,'57200011');
 assert.equal(rows[0].account.id,2);assert.ok(rows.some(row=>row.account.id===4));
 assert.ok(!rows.some(row=>[1,3].includes(row.account.id)));
 assert.ok(rows[0].reasons.some(reason=>reason.includes('Saldo pendent')));
});
test('existing journal proposal ranks first and accounts remain unchanged',()=>{
 const before=JSON.stringify(accounts);
 const rows=counterpartSuggestions(accounts,{amount:'1547.49',concept:'SERVEIS'}, {lines:[{account_id:4}],basis:'Precedent del diari'},'57200011');
 assert.equal(rows[0].account.id,4);assert.ok(rows[0].reasons.includes('Precedent del diari'));
 assert.equal(JSON.stringify(accounts),before);
 assert.deepEqual(counterpartSuggestions(accounts,{amount:'1.00',concept:'DESCONEGUT'},null,'57200011'),[]);
});
