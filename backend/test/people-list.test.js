import test from 'node:test';
import assert from 'node:assert/strict';
import {peopleFromAccounts,peopleCsvRows} from '../../frontend/src/services/people-list.js';
import {buildCsv} from '../../frontend/src/services/report-format.js';
const account=(id,code,profile={},company_id=1)=>({id,code,company_id,kind:'subaccount',description:'Person',party_profile:profile});
test('people group customer and supplier by normalized tax ID and preserve conflicting originals',()=>{
 const source=[account(1,'43000001',{name:'Person',tax_id:'b-123.456/74',phone:'111'}),account(2,'40000001',{name:'Person',tax_id:'B12345674',phone:'222'})],original=structuredClone(source);
 const people=peopleFromAccounts(source);assert.equal(people.length,1);assert.equal(people[0].tax_id,'B12345674');assert.deepEqual(people[0].roles,['customer','supplier']);assert.deepEqual(people[0].fields.phone,['111','222']);assert.deepEqual(people[0].conflicts,['phone']);assert.deepEqual(source,original);
});
test('missing tax IDs and different companies never merge and non-party accounts stay out',()=>{
 const source=[account(1,'43000001'),account(2,'40000001'),account(3,'43000002',{tax_id:'B12345674'}),account(4,'40000002',{tax_id:'B12345674'},2),account(5,'57200001')];
 assert.equal(peopleFromAccounts(source).length,4);
});
test('people CSV retains both roles, all contact values and uses safe spreadsheet escaping',()=>{
 const people=peopleFromAccounts([account(1,'43000001',{name:'=CMD()',tax_id:'B12345674',phone:'+34111'}),account(2,'40000001',{name:'=CMD()',tax_id:'B12345674',phone:'+34222'})]);
 const rows=peopleCsvRows(people);assert.equal(rows[0].length,rows[1].length);assert.equal(rows[1][2],'Client i proveïdor');assert.equal(rows[1][10],'+34111 / +34222');assert.equal(rows[1][12],'Sí');assert.ok(buildCsv(rows).includes('"\'=CMD()"'));assert.ok(buildCsv(rows).includes('"\'+34111 / +34222"'));
});
