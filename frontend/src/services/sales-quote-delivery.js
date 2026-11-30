import {deliveryResponse,downloadDeliveryFile,invoiceDeliveryError,printHtml} from './invoice-delivery.js';
import {salesQuoteError} from './sales-quotes.js';
const path=(quote,kind)=>'/sales-quotes/'+quote.id+'/'+kind+'?version='+encodeURIComponent(quote.version);
export const quoteDeliveryError=cause=>cause?.code?.startsWith('QUOTE_')?salesQuoteError(cause):invoiceDeliveryError(cause);
export async function downloadQuotePdf(quote){const file=await deliveryResponse(path(quote,'pdf'));return downloadDeliveryFile(file.body,file.filename||'pressupost.pdf');}
export async function downloadQuoteEmail(quote,body){const file=await deliveryResponse('/sales-quotes/'+quote.id+'/email-draft',{method:'POST',body:{...body,version:quote.version}});return downloadDeliveryFile(file.body,file.filename||'pressupost.eml');}
export async function printQuote(quote){const file=await deliveryResponse(path(quote,'print'));return printHtml(await file.body.text(),'Pressupost '+quote.reference);}
