import test from 'node:test';
import assert from 'node:assert/strict';
import {ledgerDefaultDates} from '../../frontend/src/services/ledger-dates.js';

test('ledger defaults show the last six calendar months up to today',()=>{
 assert.deepEqual(ledgerDefaultDates({from:'2026-01-01',to:'2026-12-31'},'2026-11-27'),{from:'2026-05-27',to:'2026-11-27'});
});
test('ledger dates stay inside the selected exercise',()=>{
 assert.deepEqual(ledgerDefaultDates({from:'2026-01-01',to:'2026-12-31'},'2026-03-10'),{from:'2026-01-01',to:'2026-03-10'});
 assert.deepEqual(ledgerDefaultDates({from:'2025-01-01',to:'2025-12-31'},'2026-11-27'),{from:'2025-06-30',to:'2025-12-31'});
 assert.deepEqual(ledgerDefaultDates({from:'2027-01-01',to:'2027-12-31'},'2026-11-27'),{from:'2027-01-01',to:'2027-01-01'});
});
test('six-month subtraction handles month ends, leap years and fiscal exercises',()=>{
 assert.deepEqual(ledgerDefaultDates({from:'2025-01-01',to:'2026-12-31'},'2026-08-31'),{from:'2026-02-28',to:'2026-08-31'});
 assert.deepEqual(ledgerDefaultDates({from:'2023-01-01',to:'2024-12-31'},'2024-08-31'),{from:'2024-02-29',to:'2024-08-31'});
 assert.deepEqual(ledgerDefaultDates({from:'2025-04-01',to:'2026-03-31'},'2026-02-10'),{from:'2025-08-10',to:'2026-02-10'});
});
