import {createContextService} from './context.js';
import {createCompanyService} from './companies.js';
import {normalizeCompanyTaxId} from '../../../shared/company-tax-id.js';
import {HttpError} from '../middleware/errors.js';
import {withTransaction} from '../db/transaction.js';
import {quoteDatabase} from '../db/company-databases.js';

// Central companies reserve IDs and support the user/company foreign keys.
export function createCompanyDatabaseContext(central,registry,{provision}={}){
 const catalog=createCompanyService(central);
 const context=async companyId=>createContextService(await registry.forCompany(companyId),Number(companyId));
 return {
  async listCompanies(allowed=null){
   const registered=new Set((await registry.list()).map(row=>Number(row.company_id)));
   const rows=(await catalog.listCompanies()).filter(row=>registered.has(Number(row.id))&&(allowed===null||allowed.includes(row.id))),result=[];
   for(const row of rows)result.push(await (await context(row.id)).getCompany(row.id));
   return result.sort((a,b)=>a.name.localeCompare(b.name)||a.id-b.id);
  },
  async getCompany(companyId){return (await context(companyId)).getCompany(companyId);},
  async getCompanyLogo(companyId){return (await context(companyId)).getCompanyLogo(companyId);},
  async getContext(companyId){return (await context(companyId)).getContext(companyId);},
  async updateCompany(companyId,body){
   if(Object.hasOwn(body,'tax_id')){
    const current=await this.getCompany(companyId);
    const previous=normalizeCompanyTaxId(current.tax_id),next=normalizeCompanyTaxId(body.tax_id);
    if(previous&&next!==previous)throw new HttpError(409,'COMPANY_DATABASE_TAX_ID_IMMUTABLE');
    if(!previous){
     const tenant=await registry.forCompany(companyId),[[centralName]]=await central.execute('SELECT DATABASE() AS name');
     const prefix=quoteDatabase(centralName.name),routes=await registry.list();
     return withTransaction(tenant,async db=>{
      // Central company locks serialize fiscal identity assignment with new-company creation.
      await db.execute('SELECT id FROM '+prefix+'.companies ORDER BY id FOR UPDATE');
      const latest=await createCompanyService(tenant).getCompany(companyId,db);
      if(normalizeCompanyTaxId(latest.tax_id)&&normalizeCompanyTaxId(latest.tax_id)!==next)throw new HttpError(409,'COMPANY_DATABASE_TAX_ID_IMMUTABLE');
      const [identities]=await db.execute('SELECT company_id,tax_id FROM '+prefix+'.company_details');
      if(next&&identities.some(row=>Number(row.company_id)!==Number(companyId)&&normalizeCompanyTaxId(row.tax_id)===next))throw new HttpError(409,'COMPANY_TAX_ID_DUPLICATE');
      // Imported profiles may be newer than the central catalog: check the live schemas too.
      for(const route of routes){
       if(Number(route.company_id)===Number(companyId))continue;
       const [[other]]=await db.execute('SELECT tax_id FROM '+quoteDatabase(route.database_name)+'.company_details WHERE company_id=?',[route.company_id]);
       if(next&&normalizeCompanyTaxId(other?.tax_id)===next)throw new HttpError(409,'COMPANY_TAX_ID_DUPLICATE');
      }
      const result=await createCompanyService(tenant).updateCompany(companyId,body,{db});
      await db.execute('INSERT INTO '+prefix+'.company_details(company_id,tax_id) VALUES (?,?) ON DUPLICATE KEY UPDATE tax_id=VALUES(tax_id)',[result.id,result.tax_id]);
      await db.execute('UPDATE '+prefix+'.companies SET name=?,business_format=?,subaccount_length=?,delivery_notes_enabled=?,sales_tickets_enabled=? WHERE id=?',[result.name,result.business_format,result.subaccount_length,result.delivery_notes_enabled,result.sales_tickets_enabled,result.id]);
      return result;
     });
    }
   }
   const result=await (await context(companyId)).updateCompany(companyId,body);
   await central.execute('UPDATE companies SET name=?,business_format=?,subaccount_length=?,delivery_notes_enabled=?,sales_tickets_enabled=? WHERE id=?',[result.name,result.business_format,result.subaccount_length,result.delivery_notes_enabled,result.sales_tickets_enabled,result.id]);
   return result;
  },
  async createCompany(body){
   if(!provision)throw new Error('COMPANY_DATABASE_PROVISIONING_UNAVAILABLE');
   const company=await catalog.createCompany(body);
   await provision(company.id);
   return this.getCompany(company.id);
  },
  async health(){await central.execute('SELECT 1');for(const row of await registry.list())await (await registry.forCompany(row.company_id)).execute('SELECT 1');return {status:'ok',database:'connected'};},
 };
}
