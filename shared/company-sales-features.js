export const companyHasDeliveryNotes=company=>company?.delivery_notes_enabled===true||company?.delivery_notes_enabled===1;
export const companyHasTickets=company=>companyHasDeliveryNotes(company)&&(company?.sales_tickets_enabled===true||company?.sales_tickets_enabled===1);
export function normalizeSalesFeatures(body,current={}){
 const result={delivery_notes_enabled:companyHasDeliveryNotes(current),sales_tickets_enabled:companyHasTickets(current)};
 for(const key of Object.keys(result))if(Object.hasOwn(body,key)){
  if(typeof body[key]!=='boolean')throw new Error('INVALID_COMPANY_SALES_FEATURES');
  result[key]=body[key];
 }
 if(result.sales_tickets_enabled&&!result.delivery_notes_enabled)throw new Error('INVALID_COMPANY_SALES_FEATURES');
 return result;
}
