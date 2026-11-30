import test from 'node:test';
import assert from 'node:assert/strict';
import {companyHasDeliveryNotes,companyHasTickets,normalizeSalesFeatures} from '../../shared/company-sales-features.js';
test('sales features default off, preserve omitted values and require delivery notes for tickets',()=>{
 assert.deepEqual(normalizeSalesFeatures({}),{delivery_notes_enabled:false,sales_tickets_enabled:false});
 assert.deepEqual(normalizeSalesFeatures({sales_tickets_enabled:true},{delivery_notes_enabled:1}),{delivery_notes_enabled:true,sales_tickets_enabled:true});
 assert.deepEqual(normalizeSalesFeatures({name:'Changed'},{delivery_notes_enabled:1,sales_tickets_enabled:1}),{delivery_notes_enabled:true,sales_tickets_enabled:true});
 for(const body of [{delivery_notes_enabled:'true'},{sales_tickets_enabled:1},{delivery_notes_enabled:null},{sales_tickets_enabled:true}])assert.throws(()=>normalizeSalesFeatures(body),/INVALID_COMPANY_SALES_FEATURES/);
 assert.throws(()=>normalizeSalesFeatures({delivery_notes_enabled:false},{delivery_notes_enabled:1,sales_tickets_enabled:1}),/INVALID_COMPANY_SALES_FEATURES/);
 assert.equal(companyHasDeliveryNotes({delivery_notes_enabled:1}),true);
 assert.equal(companyHasTickets({sales_tickets_enabled:1,delivery_notes_enabled:0}),false);
 assert.equal(companyHasTickets({sales_tickets_enabled:true,delivery_notes_enabled:true}),true);
});
