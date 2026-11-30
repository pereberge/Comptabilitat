export const generalCatalogs={
 'payment-methods':{table:'general_payment_methods',title:'Tipus de pagament',singular:'tipus de pagament',fields:[{key:'code',label:'Codi',max:20,required:true},{key:'description',label:'Descripció',max:200,required:true}]},
 'payment-terms':{table:'general_payment_terms',title:'Venciments',singular:'venciment',fields:[{key:'code',label:'Codi',max:20,required:true},{key:'days',label:'Dies',type:'number',min:0,max:3650,required:true},{key:'description',label:'Descripció',max:200,required:true}]},
 'postal-codes':{table:'general_postal_codes',title:'Poblacions i codis postals',singular:'població i codi postal',fields:[{key:'postal_code',label:'Codi postal',max:20,required:true},{key:'city',label:'Població',max:100,required:true},{key:'province',label:'Província',max:100},{key:'country',label:'País',max:100,required:true}]},
};
export const catalogPaymentMethods={transfer:'Transferència',direct_debit:'Domiciliació bancària',cash:'Efectiu',card:'Targeta',other:'Altres'};
generalCatalogs['payment-methods'].fields.push({key:'method',label:'Forma de cobrament / pagament als rebuts',type:'select',options:catalogPaymentMethods,default:'other',required:true});
export const generalCatalog=kind=>Object.hasOwn(generalCatalogs,kind)?generalCatalogs[kind]:null;
export function normalizeGeneralRecord(kind,body){
 const definition=generalCatalog(kind);if(!definition||!body||typeof body!=='object'||Array.isArray(body))throw new Error('GENERAL_TABLE_INVALID');
 const result={};for(const field of definition.fields){const value=body[field.key]??field.default??(field.required?null:'');
  if(field.type==='select'){if(!Object.hasOwn(field.options,value))throw new Error('INVALID_PAYMENT_METHOD');result[field.key]=value;}
  else if(field.type==='number'){if(!Number.isInteger(value)||value<field.min||value>field.max)throw new Error('GENERAL_TABLE_DAYS');result[field.key]=value;}
  else{if(typeof value!=='string'||value.trim().length>field.max||field.required&&!value.trim()||/[\u0000-\u001f\u007f]/.test(value))throw new Error('GENERAL_TABLE_FIELDS');result[field.key]=value.trim();}
 }
 if('code' in result){result.code=result.code.toUpperCase();if(!/^[A-Z0-9][A-Z0-9_.-]{0,19}$/.test(result.code))throw new Error('GENERAL_TABLE_CODE');}
 if('postal_code' in result)result.postal_code=result.postal_code.toUpperCase();return result;
}
