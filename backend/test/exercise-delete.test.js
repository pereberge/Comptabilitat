import test from 'node:test';
import assert from 'node:assert/strict';
import {createExerciseService} from '../src/services/exercises.js';
import {requiredPermission} from '../src/middleware/access.js';
function fixture({count=0,last=false,missing=false,fk=false}={}){
 const calls=[];let rolled=false;
 const db={async beginTransaction(){},async commit(){},async rollback(){rolled=true;},release(){},async execute(sql,params){
 calls.push({sql,params});
 if(sql.startsWith('SELECT id, subaccount_length'))return [[{id:7}]];
 if(sql.startsWith('SELECT id,name,is_default'))return [missing?[]:[{id:12,name:'2025',is_default:1}]];
 if(sql.startsWith('SELECT id FROM accounting_exercises'))return [last?[]:[{id:13}]];
 if(sql.includes('information_schema.COLUMNS c'))return [[{table_name:'journal_entries',column_name:'exercise_id',scoped:1}]];
 if(sql.startsWith('SELECT COUNT')){assert.deepEqual(params,[12,7]);return [[{total:count}]];}
 if(sql.startsWith('DELETE')&&fk)throw Object.assign(new Error(),{code:'ER_ROW_IS_REFERENCED_2'});
 return [{affectedRows:1}];
 }};
 return {service:createExerciseService({getConnection:async()=>db},7),calls,get rolled(){return rolled;}};
}
const body={exercise_id:12,confirmation:'2025'};
test('delete requires safety permission including preview',()=>{for(const [method,path] of [['GET','/exercises/12/delete-preview'],['POST','/exercises/12/delete']])assert.equal(requiredPermission(method,path),'exercise_clear');});
test('empty exercise deleted within company and default replaced',async()=>{const f=fixture();assert.equal((await f.service.deletePreview(12)).ready,true);await f.service.remove(12,body);assert.deepEqual(f.calls.find(c=>c.sql.startsWith('DELETE')).params,[7,12]);assert.deepEqual(f.calls.find(c=>c.sql.startsWith('UPDATE')).params,[7,13]);});
test('linked data appearing after preview blocks removal and rolls back',async()=>{const f=fixture({count:2});const preview=await f.service.deletePreview(12);assert.equal(preview.ready,false);assert.equal(preview.blockers[0].count,2);await assert.rejects(f.service.remove(12,body),{code:'EXERCISE_DELETE_DEPENDENCIES'});assert.equal(f.rolled,true);assert.ok(!f.calls.some(c=>c.sql.startsWith('DELETE')));});
test('last exercise, wrong confirmation and foreign exercise protected',async()=>{for(const [opts,b,code] of [[{last:true},body,'EXERCISE_DELETE_LAST'],[{}, {...body,confirmation:'wrong'},'EXERCISE_DELETE_CONFIRMATION'],[{}, {...body,exercise_id:99},'EXERCISE_DELETE_CONFIRMATION'],[{missing:true},body,'EXERCISE_NOT_FOUND']]){const f=fixture(opts);await assert.rejects(f.service.remove(12,b),{code});assert.ok(!f.calls.some(c=>c.sql.startsWith('DELETE')));}});
test('foreign key race becomes dependency conflict and rolls back',async()=>{const f=fixture({fk:true});await assert.rejects(f.service.remove(12,body),{code:'EXERCISE_DELETE_DEPENDENCIES'});assert.equal(f.rolled,true);assert.ok(!f.calls.some(c=>c.sql.startsWith('UPDATE')));});
