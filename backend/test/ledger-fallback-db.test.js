import test from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import {config} from '../src/config.js';
import {createReportService} from '../src/services/reports.js';

// These CTEs replace every application table used by the report. Only SELECTs
// run inside the report's read-only transaction; no real company data is read.
const fixtures=`WITH
companies(id,name,subaccount_length) AS (SELECT 7,'Synthetic ledger',8),
accounting_exercises(id,company_id,name,start_date,end_date) AS (
 SELECT 1,7,'2025','2025-01-01','2025-12-31'
 UNION ALL SELECT 2,7,'2026','2026-01-01','2026-12-31'
 UNION ALL SELECT 3,8,'Foreign','2026-01-01','2026-12-31'
),
accounts(id,company_id,code,description,kind,parent_id) AS (
 SELECT 10,7,'57200001','Synthetic bank','subaccount',NULL
 UNION ALL SELECT 11,7,'57200002','Empty','subaccount',NULL
 UNION ALL SELECT 12,7,'57200003','Prior exercise only','subaccount',NULL
 UNION ALL SELECT 13,7,'57200004','Future only','subaccount',NULL
 UNION ALL SELECT 14,7,'57200005','Closing only','subaccount',NULL
 UNION ALL SELECT 15,7,'57200006','Cancelled only','subaccount',NULL
 UNION ALL SELECT 20,8,'57200001','Foreign bank','subaccount',NULL
),
journal_entries(id,company_id,exercise_id,number,entry_date,status,entry_type) AS (
 SELECT 101,7,1,1,'2025-12-20','posted','normal'
 UNION ALL SELECT 102,7,2,1,'2026-01-15','posted','normal'
 UNION ALL SELECT 103,7,2,2,'2026-02-15','posted','normal'
 UNION ALL SELECT 104,7,2,3,'2026-03-01','cancelled','normal'
 UNION ALL SELECT 105,7,2,4,'2026-04-01','posted','closing'
 UNION ALL SELECT 106,7,2,5,'2026-12-15','posted','normal'
 UNION ALL SELECT 201,8,3,1,'2026-04-30','posted','normal'
),
journal_lines(id,company_id,entry_id,account_id,position,description,debit,credit) AS (
 SELECT 1,7,101,10,1,'Synthetic',CAST(100 AS DECIMAL(15,2)),CAST(0 AS DECIMAL(15,2))
 UNION ALL SELECT 2,7,102,10,1,'Synthetic',20,0
 UNION ALL SELECT 3,7,103,10,1,'Synthetic',0,5
 UNION ALL SELECT 4,7,104,10,1,'Synthetic',999,0
 UNION ALL SELECT 5,7,105,10,1,'Synthetic',0,7
 UNION ALL SELECT 6,7,106,10,1,'Synthetic',8,0
 UNION ALL SELECT 7,7,101,12,2,'Synthetic',100,0
 UNION ALL SELECT 8,7,106,13,2,'Synthetic',8,0
 UNION ALL SELECT 9,7,105,14,2,'Synthetic',0,7
 UNION ALL SELECT 10,7,104,15,2,'Synthetic',999,0
 UNION ALL SELECT 11,8,201,20,1,'Synthetic',999,0
)
`;

test('ledger empty-period fallback with synthetic SQL fixtures',{skip:process.env.TEST_MYSQL!=='1'},async t=>{
 const pool=mysql.createPool(config.database);
 const reports=createReportService({async getConnection(){
  const db=await pool.getConnection();
  return {query:(...args)=>db.query(...args),execute:(sql,params)=>db.execute(fixtures+sql,params),commit:()=>db.commit(),rollback:()=>db.rollback(),release:()=>db.release()};
 }},7);
 const query={company_id:7,exercise_id:2,account_id:10,from:'2026-05-01',to:'2026-06-01',exclude_closing:true,fallback_latest:true};
 try{
  await t.test('an empty interval expands to the last prior posted entry and retains exact balances',async()=>{
   const result=await reports.ledger(query);
   assert.equal(result.from,'2026-02-15');assert.equal(result.to,'2026-06-01');assert.deepEqual(result.rows.map(row=>row.entry_id),[103]);
   assert.deepEqual(result.range_adjustment,{requested_from:query.from,requested_to:query.to,last_entry_date:'2026-02-15'});
   assert.equal(result.totals.opening,'20.00');assert.equal(result.totals.credit,'5.00');assert.equal(result.totals.closing,'15.00');
  });
  await t.test('existing results and callers without fallback keep their requested dates',async()=>{
   const populated=await reports.ledger({...query,from:'2026-01-01',to:'2026-02-28'});
   assert.equal(populated.from,'2026-01-01');assert.deepEqual(populated.rows.map(row=>row.entry_id),[102,103]);assert.equal(populated.range_adjustment,undefined);
   for(const fallback_latest of [undefined,false,'false']){
    const empty=await reports.ledger({...query,fallback_latest});assert.equal(empty.from,query.from);assert.equal(empty.rows.length,0);assert.equal(empty.range_adjustment,undefined);
   }
  });
  await t.test('closing exclusions also apply to the fallback lookup',async()=>{
   const included=await reports.ledger({...query,exclude_closing:false});assert.equal(included.from,'2026-04-01');assert.deepEqual(included.rows.map(row=>row.entry_id),[105]);
   const annual=await reports.ledger({...query,exclude_closing:false,exclude_annual:true});assert.equal(annual.from,'2026-02-15');assert.deepEqual(annual.rows.map(row=>row.entry_id),[103]);
  });
  await t.test('empty, future-only, cancelled and prior-exercise-only accounts do not invent a fallback',async()=>{
   for(const account_id of [11,12,13,15]){
    const result=await reports.ledger({...query,account_id});assert.equal(result.from,query.from);assert.equal(result.rows.length,0);assert.equal(result.range_adjustment,undefined);
   }
   const closing=await reports.ledger({...query,account_id:14,exclude_annual:true});assert.equal(closing.rows.length,0);assert.equal(closing.range_adjustment,undefined);
  });
  await t.test('multi-exercise fallback can reach an earlier selected exercise without combining annual balances',async()=>{
   const result=await reports.ledger({...query,account_id:12,multi_exercise:true,exercise_from_id:1,exercise_to_id:2});
   assert.equal(result.from,'2025-12-20');assert.equal(result.to,query.to);assert.equal(result.sections.length,2);
   assert.deepEqual(result.sections[0].rows.map(row=>row.entry_id),[101]);assert.equal(result.sections[0].totals.closing,'100.00');
   assert.equal(result.sections[1].rows.length,0);assert.equal(result.sections[1].totals.closing,'0.00');
   const restricted=await reports.ledger({...query,account_id:12,multi_exercise:true,exercise_from_id:2,exercise_to_id:2});assert.equal(restricted.range_adjustment,undefined);assert.equal(restricted.sections[0].rows.length,0);
  });
  await t.test('company scope, account ownership, exercise ownership and flag validation remain enforced',async()=>{
   for(const [change,code]of [[{company_id:8},'INVALID_COMPANY'],[{account_id:20},'ACCOUNT_NOT_FOUND'],[{exercise_id:3},'EXERCISE_NOT_FOUND'],[{fallback_latest:'yes'},'INVALID_REPORT_FILTER']]){
    await assert.rejects(reports.ledger({...query,...change}),error=>error.code===code);
   }
  });
 }finally{await pool.end();}
});
