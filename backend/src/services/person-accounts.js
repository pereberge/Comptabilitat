import {normalizePartyProfile} from '../../../shared/account-party.js';
import {partyTaxId} from '../../../shared/party-identity.js';
import {hash} from './invoice-validation.js';
import {HttpError} from '../middleware/errors.js';
export const parsePersonJson=value=>typeof value==='string'?JSON.parse(value):value;
export async function attachPersonAccount(db,companyId,accountId,profile){
 const tax=partyTaxId(profile?.tax_id);if(!tax)return;
 let person;
 try{[[person]]=await db.execute('SELECT id,profile FROM people WHERE company_id=? AND tax_key=?',[companyId,tax]);}catch(error){if(error.code==='ER_NO_SUCH_TABLE')return;throw error;}
 if(!person)return;
 await db.execute('INSERT INTO person_accounts(company_id,person_id,account_id) VALUES (?,?,?)',[companyId,person.id,accountId]);
 await db.execute('UPDATE accounts SET party_profile=? WHERE company_id=? AND id=?',[JSON.stringify(parsePersonJson(person.profile)),companyId,accountId]);
}
export async function checkPersonAccountEdit(db,companyId,accountId,profile){
 let person;
 try{[[person]]=await db.execute('SELECT p.profile FROM people p JOIN person_accounts l ON l.company_id=p.company_id AND l.person_id=p.id WHERE l.company_id=? AND l.account_id=?',[companyId,accountId]);}catch(error){if(error.code==='ER_NO_SUCH_TABLE')return;throw error;}
 if(person&&(profile===null||hash(normalizePartyProfile(parsePersonJson(person.profile)))!==hash(normalizePartyProfile(profile))))throw new HttpError(409,'PERSON_SHARED_PROFILE');
}
