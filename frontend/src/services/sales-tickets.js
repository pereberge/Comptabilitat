import {api} from './accounting.js';
import {salesDeliveryError} from './sales-delivery-notes.js';
export const salesTicketApi=(path='',options={})=>api('/sales-tickets'+path,{timeoutMs:60000,...options});
const errors={
 COMPANY_TICKETS_DISABLED:'Activa els tiquets de venda a la fitxa de l’empresa.',
 COMPANY_DELIVERY_NOTES_DISABLED:'Activa els albarans a la fitxa de l’empresa.',
 SALES_TICKET_PRICE_REQUIRED:'Completa el preu de totes les línies del tiquet.',
 SALES_TICKET_SELECTION:'Selecciona tiquets diferents i revisa’n les versions.',
 SALES_TICKET_NOT_FOUND:'No s’ha trobat el tiquet en aquesta empresa.',
 SALES_TICKET_CHANGED:'El tiquet ha canviat. Torna’l a obrir abans de continuar.',
 SALES_TICKET_NOT_DRAFT:'Només es poden editar tiquets en esborrany.',
 SALES_TICKET_NOT_CONFIRMED:'Només es poden convertir tiquets confirmats.',
 SALES_TICKET_LINKED:'El tiquet ja té un albarà vinculat.',
 SALES_TICKET_CANCELLED:'El tiquet ja està cancel·lat.',
 SALES_TICKET_REVIEW_REQUIRED:'Revisa les dades i marca la confirmació.',
 SALES_TICKET_CUSTOMER:'Tots els tiquets han de pertànyer al mateix client.',
 SALES_TICKET_DATE:'La data de l’albarà no pot ser anterior als tiquets.',
 SALES_TICKET_DUPLICATE:'Ja existeix un tiquet amb aquesta referència.',
 SALES_TICKET_FILTER:'Revisa les dates i els filtres del llistat.',
};
export const salesTicketError=cause=>errors[cause?.code]||salesDeliveryError(cause);
