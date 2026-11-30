import {api} from './accounting.js';
import {salesDeliveryError} from './sales-delivery-notes.js';
export const salesQuoteApi=(path='',options={})=>api('/sales-quotes'+path,{timeoutMs:60000,...options});
export const salesQuoteStatus={draft:'Esborrany',confirmed:'Confirmat',accepted:'Acceptat',cancelled:'Cancel·lat'};
const errors={
 QUOTE_VALIDITY:'La data final de validesa ha de ser igual o posterior a la data del pressupost.',
 QUOTE_ITEM_REQUIRED:'Selecciona articles actius d’aquesta empresa a totes les línies.',
 QUOTE_DUPLICATE_ITEM:'Cada article només pot aparèixer una vegada al pressupost.',
 QUOTE_PRICE_REQUIRED:'Completa els preus de tots els articles.',
 QUOTE_NOT_FOUND:'No s’ha trobat el pressupost en aquesta empresa.',
 QUOTE_CHANGED:'El pressupost ha canviat. Tanca’l i torna’l a obrir abans de continuar.',
 QUOTE_REVIEW_REQUIRED:'Revisa les dades i marca la confirmació.',
 QUOTE_CANCELLED:'El pressupost ja està cancel·lat.',
 QUOTE_STATUS:'L’estat del pressupost no permet aquesta operació.',
 QUOTE_EXPIRED:'El pressupost no és vigent: comprova la data inicial i la data final de validesa.',
 QUOTE_NOT_DRAFT:'Només es poden editar pressupostos en esborrany.',
 QUOTE_DUPLICATE:'Ja existeix un pressupost amb aquesta referència.',
 QUOTE_FILTER:'Revisa les dates i els filtres del llistat.',
 QUOTE_EMAIL_NOT_READY:'Confirma el pressupost i comprova que sigui vigent abans de preparar el correu.',
};
export const salesQuoteError=cause=>errors[cause?.code]||salesDeliveryError(cause);
