import {purchaseNumber,purchaseDecimal,purchaseLine} from './purchases.js';
export function articleTaxRate(value){
 try{if(value===undefined)return '21.00';if(value===null||value==='')throw new Error();const rate=purchaseNumber(value,2);if(rate>10000n)throw new Error();return purchaseDecimal(rate,2);}catch{throw new Error('ARTICLE_INVALID_TAX');}
}

export function articlePrice(value){
 if(value==null||value==='')return null;
 try{return purchaseDecimal(purchaseNumber(value));}catch{throw new Error('ARTICLE_INVALID_PRICE');}
}

export function articleInvoiceBase(value){
 const price=articlePrice(value);
 return price===null?'':purchaseLine({quantity:'1',unit_price:price,discount_rate:'0',tax_rate:'0'}).base;
}
