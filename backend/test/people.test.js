import test from 'node:test';
import {parsePeopleCsv} from '../../shared/people-csv.js';
import {buildCsv} from '../../frontend/src/services/report-format.js';
import assert from 'node:assert/strict';
import {normalizePerson,normalizePersonPayments} from '../src/services/people.js';
import {checkPersonAccountEdit} from '../src/services/person-accounts.js';
import {directoryPeople,peopleCsvRows,peopleTransferCsvRows,personRole} from '../../frontend/src/services/people-list.js';
test('person profiles validate roles and normalize fiscal identity',()=>{
 const person=normalizePerson({profile:{name:' Shared ',tax_id:'b-123.456/74'},roles:['supplier','customer']});assert.equal(person.profile.name,'Shared');assert.equal(person.profile.tax_id,'B12345674');assert.deepEqual(person.roles,['customer','supplier']);
 for(const roles of [undefined,['unknown'],['customer','customer'],'customer'])assert.throws(()=>normalizePerson({profile:{name:'Person'},roles}));
 assert.throws(()=>normalizePerson({profile:{name:''},roles:[]}));assert.deepEqual(normalizePerson({profile:{name:'Person'},roles:[]}).roles,[]);
});
test('person payment edits reject ambiguous or duplicated targets and validate bank conditions',()=>{
 assert.deepEqual(normalizePersonPayments(undefined),[]);const settings={payment_method:'direct_debit',due_days:0,iban:'ES9121000418450200051332'};
 assert.equal(normalizePersonPayments([{role:'customer',profile:settings}])[0].profile.due_days,0);
 for(const value of [{},[{role:'unknown',profile:settings}],[{account_id:1,role:'customer',profile:settings}],[{account_id:0,role:'customer',profile:settings}],[{account_id:1,profile:settings},{account_id:1,profile:settings}],[{role:'customer',profile:{iban:'ES1234'}}]])assert.throws(()=>normalizePersonPayments(value));
});
test('shared account guard compares profile values independently of JSON key order',async()=>{
 const db={async execute(){return [[{profile:{phone:'111',name:'Shared',tax_id:'B12345674'}}]];}};
 await checkPersonAccountEdit(db,1,1,{name:'Shared',tax_id:'B12345674',phone:'111'});
 await assert.rejects(checkPersonAccountEdit(db,1,1,{name:'Shared',tax_id:'B12345674',phone:'222'}),{code:'PERSON_SHARED_PROFILE'});
 await assert.rejects(checkPersonAccountEdit(db,1,1,null),{code:'PERSON_SHARED_PROFILE'});
});
test('directory retains standalone people and a shared person without NIF across both roles',()=>{
 const records=[{id:1,key:'person:1',profile:{name:'Standalone'},roles:[],accounts:[],conflicts:[]},{id:2,key:'person:2',profile:{name:'Shared',phone:'111'},roles:['customer','supplier'],accounts:[{id:10,code:'43000001',kind:'subaccount'},{id:20,code:'40000001',kind:'subaccount'}],conflicts:[]}];
 const all=directoryPeople(records);assert.equal(all.length,2);assert.equal(personRole(all.find(row=>row.id===1)),'Persona');assert.equal(all.find(row=>row.id===2).accounts.length,2);
 const clients=directoryPeople(records,'customer');assert.equal(clients.length,1);assert.equal(clients[0].accounts.length,1);assert.equal(clients[0].source.accounts.length,2);assert.ok(!JSON.stringify(peopleCsvRows(clients)).includes('40000001'));
});

test('inactive canonical person exports the same complete format accepted by import',()=>{
 const source={id:1,key:'person:1',active:false,profile:{name:'Shared',tax_id:'B12345674'},roles:['customer','supplier'],conflicts:[],accounts:[{id:1,kind:'subaccount',code:'43000001',payment_profile:{iban:'ES9121000418450200051332',due_days:15}},{id:2,kind:'subaccount',code:'40000001',payment_profile:{due_days:60}}]};
 const [row]=parsePeopleCsv(buildCsv(peopleTransferCsvRows(directoryPeople([source]))));
 assert.equal(row.error,undefined);assert.equal(row.active,false);assert.deepEqual(row.roles,['customer','supplier']);assert.equal(row.payments.customer.due_days,15);assert.equal(row.payments.supplier.due_days,60);assert.equal(row.payments.customer.iban,'ES9121000418450200051332');
 assert.equal(normalizePerson({profile:{name:'A'},roles:[],active:false}).active,false);
 assert.throws(()=>normalizePerson({profile:{name:'A'},roles:[],active:'No'}));
});
