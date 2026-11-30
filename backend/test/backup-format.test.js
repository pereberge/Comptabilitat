import test from 'node:test';
import assert from 'node:assert/strict';
import {TABLE_ORDER,sealBackup,packBackup,readBackup,binaryValue} from '../src/services/backup-format.js';
function fixture(){
 const tables=Object.fromEntries(TABLE_ORDER.map(table=>[table,[]]));
 tables.companies=[{id:1,name:'Test SL',subaccount_length:8}];
 tables.accounting_exercises=[{id:2,company_id:1,name:'2026',start_date:'2026-01-01',end_date:'2026-12-31',status:'open'}];
 tables.accounts=[{id:3,company_id:1,code:'1',description:'Group',kind:'account',parent_id:null},{id:4,company_id:1,code:'10000001',description:'Capital',kind:'subaccount',parent_id:3},{id:5,company_id:1,code:'5',description:'Group',kind:'account',parent_id:null},{id:6,company_id:1,code:'57200001',description:'Bank',kind:'subaccount',parent_id:5}];
 tables.journal_entries=[{id:7,company_id:1,exercise_id:2,number:1,entry_date:'2026-01-01',description:'Capital'}];
 tables.journal_lines=[{id:8,company_id:1,entry_id:7,account_id:6,position:1,debit:'9999999999999.99',credit:'0.00'},{id:9,company_id:1,entry_id:7,account_id:4,position:2,debit:'0.00',credit:'9999999999999.99'}];
 return {format:'contabilitat-backup',version:1,created_at:'2026-10-21T10:00:00Z',scope:{kind:'exercise',exercise_id:2},tables,references:Object.fromEntries(TABLE_ORDER.map(table=>[table,[]])),schema:Object.fromEntries(TABLE_ORDER.map(table=>[table,Object.keys(tables[table][0]||{})]))};
}
const code=expected=>error=>error.code===expected;
test('sales delivery notes survive backups and old archives while invalid documents are rejected',()=>{
 const value=fixture();
 value.tables.accounts.push({id:70,company_id:1,code:'4',description:'Parties',kind:'account',parent_id:null},{id:71,company_id:1,code:'43000001',description:'Customer',kind:'subaccount',parent_id:70});
 value.tables.sales_delivery_notes=[{id:80,company_id:1,customer_account_id:71,reference:'AV-2026-1',document_date:'2026-11-28',status:'draft',notes:'',cancel_reason:'',version:1,request_id:'00000000-0000-0000-0000-000000000080'}];
 value.tables.sales_delivery_note_lines=[{id:81,company_id:1,document_id:80,position:1,item_id:null,description:'Synthetic',quantity:'2.500000',unit_price:'3.100000',discount_rate:'10.00000',tax_rate:'21.00'}];
 for(const table of ['accounts','sales_delivery_notes','sales_delivery_note_lines'])value.schema[table]=Object.keys(value.tables[table][0]);
 assert.deepEqual(readBackup(packBackup(sealBackup(value))).tables.sales_delivery_notes,value.tables.sales_delivery_notes);
 for(const change of [data=>data.tables.sales_delivery_notes[0].customer_account_id=4,data=>data.tables.sales_delivery_notes[0].document_date='2026-02-31',data=>data.tables.sales_delivery_notes[0].status='posted',data=>data.tables.sales_delivery_notes[0].version=0,data=>data.tables.sales_delivery_note_lines[0].quantity='-1',data=>data.tables.sales_delivery_note_lines=[]]){
  const invalid=structuredClone(value);change(invalid);assert.throws(()=>readBackup(packBackup(sealBackup(invalid))),code('BACKUP_INVALID_ACCOUNTING'));
 }
 const old=fixture();for(const table of ['sales_delivery_notes','sales_delivery_note_lines'])for(const section of ['tables','references','schema'])delete old[section][table];
 assert.deepEqual(readBackup(packBackup(sealBackup(old))).tables.sales_delivery_notes,[]);
});
test('treasury plans survive backups while old archives and invalid amounts or banks remain controlled',()=>{
 const value=fixture();value.tables.treasury_plans=[{id:50,company_id:1,direction:'received',description:'Expected supplier payment',expected_date:'2026-11-20',amount:'100.00',bank_account_id:6,status:'pending',linked_receipt_id:null,version:1,request_id:'00000000-0000-0000-0000-000000000050'}];value.schema.treasury_plans=Object.keys(value.tables.treasury_plans[0]);
 assert.equal(readBackup(packBackup(sealBackup(value))).tables.treasury_plans[0].amount,'100.00');
 for(const patch of [{amount:'-1.00'},{bank_account_id:4},{expected_date:'2026-02-31'},{status:'linked'}]){const invalid=structuredClone(value);Object.assign(invalid.tables.treasury_plans[0],patch);assert.throws(()=>readBackup(packBackup(sealBackup(invalid))),code('BACKUP_INVALID_ACCOUNTING'));}
 const old=fixture();for(const table of ['treasury_plans','treasury_receipt_accounts'])for(const section of ['tables','references','schema'])delete old[section][table];assert.deepEqual(readBackup(packBackup(sealBackup(old))).tables.treasury_plans,[]);
});
test('pre-care backups adapt numeric lot names only after verifying their original checksum',()=>{
 const data=fixture();data.tables.pig_farms=[{id:30,company_id:1,code:'12',name:'Farm'}];data.tables.farm_lots=[{id:31,company_id:1,farm_id:30,code:'1',entry_date:'2026-01-01',exit_date:null}];data.schema.pig_farms=Object.keys(data.tables.pig_farms[0]);data.schema.farm_lots=Object.keys(data.tables.farm_lots[0]);
 for(const section of ['schema','tables','references'])delete data[section].farm_care_costs;
 const archive=sealBackup(data),loaded=readBackup(packBackup(archive));assert.equal(loaded.tables.farm_lots[0].code,'12-1');assert.equal(loaded.checksum,archive.checksum);assert.equal(archive.tables.farm_lots[0].code,'1');
 for(const table of ['pig_farms','farm_lots']){const broken=structuredClone(data);broken.tables[table]=[null];assert.throws(()=>readBackup(packBackup(sealBackup(broken))),code('BACKUP_INVALID_FILE'));}
});
test('backup format preserves exact cents beyond Number precision in compressed and JSON files',()=>{
 const data=sealBackup(fixture());
 for(const file of [packBackup(data),Buffer.from(JSON.stringify(data))])assert.deepEqual(readBackup(file),data);
 const changed=fixture();changed.tables.journal_lines[0].debit='9999999999999.98';
 assert.throws(()=>readBackup(packBackup(sealBackup(changed))),code('BACKUP_INVALID_ACCOUNTING'));
});
test('backup format rejects corruption, foreign company rows, duplicated keys and missing links',()=>{
 const data=sealBackup(fixture()),modified=structuredClone(data);modified.tables.companies[0].name='Changed';
 assert.throws(()=>readBackup(packBackup(modified)),code('BACKUP_CHECKSUM'));
 for(const [mutate,expected]of [
  [value=>value.tables.accounts[0].company_id=99,'BACKUP_INVALID_FILE'],
  [value=>value.tables.accounts.push(value.tables.accounts[0]),'BACKUP_INVALID_FILE'],
  [value=>value.tables.journal_lines[0].account_id=999,'BACKUP_BROKEN_LINKS'],
  [value=>value.tables.journal_entries[0].entry_date='2027-01-01','BACKUP_INVALID_ACCOUNTING'],
  [value=>value.tables.secrets=[],'BACKUP_INVALID_FILE'],
  [value=>value.tables.accounts[0].parent_id=4,'BACKUP_INVALID_ACCOUNTING'],
 ]){
  const value=fixture();mutate(value);assert.throws(()=>readBackup(packBackup(sealBackup(value))),code(expected));
 }
 for(const file of [Buffer.alloc(0),Buffer.from('null'),Buffer.from('{'),Buffer.from([0x1f,0x8b,0,0])])assert.throws(()=>readBackup(file),code('BACKUP_INVALID_FILE'));
});
test('multiple-year backup metadata must identify exactly its selected periods',()=>{
 const data=fixture();data.tables.accounting_exercises.push({...data.tables.accounting_exercises[0],id:20,name:'2025',start_date:'2025-01-01',end_date:'2025-12-31'});data.scope={kind:'exercises',exercise_ids:[20,2]};
 assert.equal(readBackup(packBackup(sealBackup(data))).tables.accounting_exercises.length,2);
 for(const exercise_ids of [[],[2],[2,2],[2,21],['2',20]]){
  const changed=structuredClone(data);changed.scope.exercise_ids=exercise_ids;assert.throws(()=>readBackup(packBackup(sealBackup(changed))),code('BACKUP_INVALID_FILE'));
 }
});
test('binary backup values preserve every byte and reject invalid or ambiguous base64',()=>{
 const data=Buffer.from([0,1,127,128,255]);
 assert.deepEqual(binaryValue({$binary_base64:data.toString('base64')}),data);
 for(const value of [null,{},'AAAA',{$binary_base64:'not base64'},{$binary_base64:'YQ'},{ $binary_base64:'YQ==',extra:true }])assert.throws(()=>binaryValue(value),code('BACKUP_INVALID_FILE'));
});

test('article prices survive backups and absent legacy prices remain valid',()=>{
 const value=fixture();value.tables.purchase_units=[{id:90,company_id:1,code:'u',name:'Unitats',dimension:'unit',base_unit_id:null,conversion_factor:'1.000000000'}];value.tables.purchase_items=[{id:91,company_id:1,code:'A',description:'Article',unit_id:90,active:1,sales_price:'12.345678'}];
 for(const table of ['purchase_units','purchase_items'])value.schema[table]=Object.keys(value.tables[table][0]);
 assert.equal(readBackup(packBackup(sealBackup(value))).tables.purchase_items[0].sales_price,'12.345678');
  const vat=structuredClone(value);vat.tables.purchase_items[0].tax_rate='0.00';vat.schema.purchase_items.push('tax_rate');assert.equal(readBackup(packBackup(sealBackup(vat))).tables.purchase_items[0].tax_rate,'0.00');vat.tables.purchase_items[0].tax_rate='101.00';assert.throws(()=>readBackup(packBackup(sealBackup(vat))),code('BACKUP_INVALID_ACCOUNTING'));
 const invalid=structuredClone(value);invalid.tables.purchase_items[0].sales_price='-1';assert.throws(()=>readBackup(packBackup(sealBackup(invalid))),code('BACKUP_INVALID_ACCOUNTING'));
 const old=structuredClone(value);delete old.tables.purchase_items[0].sales_price;old.schema.purchase_items=old.schema.purchase_items.filter(column=>column!=='sales_price');assert.equal(readBackup(packBackup(sealBackup(old))).tables.purchase_items[0].sales_price,undefined);
});

test('ticket provenance survives archives and rejects altered source prices',()=>{
 const value=fixture();value.tables.accounts.push({id:70,company_id:1,code:'4',description:'Parties',kind:'account',parent_id:null},{id:71,company_id:1,code:'43000001',description:'Customer',kind:'subaccount',parent_id:70});
 const line={position:1,item_id:null,description:'Source article',quantity:'1.000000',unit_price:'10.000000',discount_rate:'0.00000',tax_rate:'21.00'};
 value.tables.sales_tickets=[{id:80,company_id:1,customer_account_id:71,reference:'T-1',document_date:'2026-11-28',status:'confirmed',notes:'',version:3,request_id:'00000000-0000-0000-0000-000000000080'}];
 value.tables.sales_ticket_lines=[{...line,id:81,company_id:1,document_id:80}];
 value.tables.sales_delivery_notes=[{id:90,company_id:1,customer_account_id:71,reference:'A-1',document_date:'2026-11-28',status:'draft',notes:'',version:1,request_id:'00000000-0000-0000-0000-000000000090'}];
 value.tables.sales_delivery_note_lines=[{...line,id:91,company_id:1,document_id:90}];
 value.tables.sales_ticket_delivery_notes=[{id:92,company_id:1,ticket_id:80,note_id:90,position:1,source_version:2,source_hash:'a'.repeat(64)}];
 for(const table of ['accounts','sales_tickets','sales_ticket_lines','sales_delivery_notes','sales_delivery_note_lines','sales_ticket_delivery_notes'])value.schema[table]=Object.keys(value.tables[table][0]);
 assert.equal(readBackup(packBackup(sealBackup(value))).tables.sales_ticket_delivery_notes[0].ticket_id,80);
 for(const mutate of [data=>data.tables.sales_ticket_lines[0].unit_price='11.000000',data=>data.tables.sales_ticket_lines[0].unit_price=null,data=>data.tables.sales_ticket_delivery_notes[0].position=2,data=>data.tables.sales_tickets[0].customer_account_id=null]){const invalid=structuredClone(value);mutate(invalid);assert.throws(()=>readBackup(packBackup(sealBackup(invalid))));}
 const old=fixture();for(const table of ['sales_tickets','sales_ticket_lines','sales_ticket_delivery_notes'])for(const part of ['tables','references','schema'])delete old[part][table];assert.deepEqual(readBackup(packBackup(sealBackup(old))).tables.sales_tickets,[]);
});

test('shared people and links survive archives while mismatched account profiles are rejected',()=>{
 const value=fixture(),profile={name:'Shared',tax_id:'B12345674',phone:'111'};
 value.tables.accounts.push({id:70,company_id:1,code:'4',description:'Parties',kind:'account',parent_id:null},{id:71,company_id:1,code:'43000001',description:'Shared',kind:'subaccount',parent_id:70,party_profile:{...profile}});
 value.tables.people=[{id:80,company_id:1,profile:{...profile},tax_key:'B12345674',active:0,version:1,request_id:'00000000-0000-0000-0000-000000000080'}];value.tables.person_accounts=[{id:81,company_id:1,person_id:80,account_id:71}];
 for(const table of ['accounts','people','person_accounts'])value.schema[table]=[...new Set(value.tables[table].flatMap(row=>Object.keys(row)))];assert.equal(readBackup(packBackup(sealBackup(value))).tables.people[0].profile.phone,'111');
 for(const change of [data=>data.tables.people[0].active=2,data=>data.tables.people[0].tax_key='OTHER',data=>data.tables.people[0].version=0,data=>data.tables.person_accounts[0].account_id=6,data=>data.tables.people[0].profile.phone='222']){const invalid=structuredClone(value);change(invalid);assert.throws(()=>readBackup(packBackup(sealBackup(invalid))));}
 const old=fixture();for(const table of ['people','person_accounts'])for(const part of ['tables','references','schema'])delete old[part][table];assert.deepEqual(readBackup(packBackup(sealBackup(old))).tables.people,[]);
});

test('quote archives preserve expiry and reject invalid acceptance dates or repeated articles',()=>{
 const value=fixture();value.tables.accounts.push({id:70,company_id:1,code:'4',description:'Parties',kind:'account',parent_id:null},{id:71,company_id:1,code:'43000001',description:'Client',kind:'subaccount',parent_id:70});
 value.tables.purchase_units=[{id:80,company_id:1,code:'u',name:'Unitats',dimension:'unit',base_unit_id:null,conversion_factor:'1.000000000'}];value.tables.purchase_items=[{id:81,company_id:1,code:'A',description:'Article',unit_id:80,active:1,sales_price:null}];
 value.tables.sales_quotes=[{id:90,company_id:1,customer_account_id:71,reference:'P-1',document_date:'2026-02-01',valid_until:'2026-03-31',status:'accepted',notes:'',version:3,accepted_on:'2026-02-28',confirmed_by:'test',customer_snapshot:{name:'Client'},issuer_snapshot:{id:1,name:'Test SL'},request_id:'00000000-0000-0000-0000-000000000090'}];
 value.tables.sales_quote_lines=[{id:91,company_id:1,document_id:90,position:1,item_id:81,description:'Article',quantity:'1.000000',unit_price:'12.345678',discount_rate:'0.00000',tax_rate:'21.00'}];
 for(const table of ['accounts','purchase_units','purchase_items','sales_quotes','sales_quote_lines'])value.schema[table]=[...new Set(value.tables[table].flatMap(row=>Object.keys(row)))];
 assert.equal(readBackup(packBackup(sealBackup(value))).tables.sales_quote_lines[0].unit_price,'12.345678');
 for(const change of [data=>data.tables.sales_quotes[0].valid_until='2026-01-31',data=>data.tables.sales_quotes[0].accepted_on='2026-02-30',data=>data.tables.sales_quotes[0].accepted_on=null,data=>data.tables.sales_quotes[0].issuer_snapshot.id=2,data=>data.tables.sales_quote_lines.push({...data.tables.sales_quote_lines[0],id:92,position:2})]){const invalid=structuredClone(value);change(invalid);assert.throws(()=>readBackup(packBackup(sealBackup(invalid))));}
 const old=fixture();for(const table of ['sales_quotes','sales_quote_lines'])for(const part of ['tables','references','schema'])delete old[part][table];assert.deepEqual(readBackup(packBackup(sealBackup(old))).tables.sales_quotes,[]);
});
