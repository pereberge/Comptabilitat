import {generalCatalog,normalizeGeneralRecord} from '../../../shared/general-tables.js';
import {HttpError} from '../middleware/errors.js';
import {id,fail} from './validation.js';
// Shared reference tables always use the central database.
export function createGeneralCatalogService(central){
 function definition(kind){const result=generalCatalog(kind);if(!result)throw new HttpError(404,'GENERAL_TABLE_NOT_FOUND');return result;}
 async function get(kind,target){const {table}=definition(kind);const [[row]]=await central.execute('SELECT * FROM '+table+' WHERE id=?',[id(target)]);if(!row)throw new HttpError(404,'GENERAL_RECORD_NOT_FOUND');return row;}
 return {
  async list(kind,query={}){const {table,fields}=definition(kind);let filter='',params=[];if(kind==='postal-codes'&&query.search!==undefined){if(typeof query.search!=='string'||query.search.trim().length>100)fail('GENERAL_TABLE_FIELDS');if(query.search.trim().length<2)return [];filter=" WHERE INSTR(CONCAT_WS(' ',postal_code,city,province,country),?)>0";params=[query.search.trim()];}const [rows]=await central.execute('SELECT * FROM '+table+filter+' ORDER BY '+fields.map(field=>field.key).join(',')+',id'+(filter?' LIMIT 100':''),params);return rows;},
  async save(kind,body,target){
   const {table}=definition(kind);if(kind==='payment-methods'&&target!==undefined&&body&&body.method===undefined)body={...body,method:(await get(kind,target)).method};let data;try{data=normalizeGeneralRecord(kind,body);}catch(error){fail(error.message);}const keys=Object.keys(data),values=Object.values(data);
   try{
    if(target!==undefined){target=id(target);const version=id(body.version);const [result]=await central.execute('UPDATE '+table+' SET '+keys.map(key=>key+'=?').join(',')+',version=version+1 WHERE id=? AND version=?',[...values,target,version]);if(!result.affectedRows){await get(kind,target);throw new HttpError(409,'GENERAL_RECORD_CHANGED');}}
    else{const [result]=await central.execute('INSERT INTO '+table+' ('+keys.join(',')+') VALUES ('+keys.map(()=>'?').join(',')+')',values);target=result.insertId;}
    return get(kind,target);
   }catch(error){if(error.code==='ER_DUP_ENTRY')throw new HttpError(409,'GENERAL_RECORD_DUPLICATE');throw error;}
  },
 };
}
