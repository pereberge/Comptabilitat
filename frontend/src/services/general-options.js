import {api} from './accounting.js';
const pending=new Map();
export function generalOptions(kind){
 if(!pending.has(kind)){const request=api('/general-tables/'+kind).finally(()=>{if(pending.get(kind)===request)pending.delete(kind);});pending.set(kind,request);}return pending.get(kind);
}
