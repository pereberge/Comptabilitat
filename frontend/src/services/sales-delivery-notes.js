import {api} from './accounting.js';
import {treasuryError} from '../locales/treasury.js';

export const salesDeliveryApi=(path='',options={})=>api('/sales-delivery-notes'+path,{timeoutMs:60000,...options});
export const salesDeliveryStatus={draft:'Esborrany',confirmed:'Confirmat',cancelled:'Cancel·lat'};
const errors={
 COMPANY_DELIVERY_NOTES_DISABLED:'Activa els albarans a la fitxa de l’empresa.',
 SALES_TICKET_NOTE_LOCKED:'Aquest albarà conserva les línies dels tiquets d’origen i no es pot editar.',
 DATABASE_NOT_INITIALIZED:'Falten les migracions dels albarans de venda a la base de dades d’aquesta empresa.',
 SERVICE_UNAVAILABLE:'No s’ha pogut completar l’operació. Comprova el servidor i les migracions dels albarans de venda.',
 SALES_DELIVERY_NOTE_INVALID:'Revisa les dades de l’albarà.',SALES_DELIVERY_NOTE_LINES:'Cal entre 1 i 100 línies amb descripció.',
 SALES_DELIVERY_NOTE_AMOUNT:'Revisa les quantitats, els preus, els descomptes i l’IVA. Quantitats i preus admeten fins a sis decimals.',
 SALES_DELIVERY_NOTE_CUSTOMER:'Selecciona un client d’aquesta empresa amb subcompte 430 o 440.',SALES_DELIVERY_NOTE_ITEM:'Un article no pertany a aquesta empresa.',
 SALES_DELIVERY_NOTE_NOT_FOUND:'No s’ha trobat l’albarà en aquesta empresa.',SALES_DELIVERY_NOTE_NOT_DRAFT:'Només es poden editar albarans en esborrany.',
 SALES_DELIVERY_NOTE_CHANGED:'L’albarà ha canviat. Tanca’l i torna’l a obrir abans de continuar.',SALES_DELIVERY_NOTE_DUPLICATE:'Ja existeix un albarà amb aquesta referència.',
 SALES_DELIVERY_NOTE_REVIEW_REQUIRED:'Revisa l’albarà i marca la confirmació.',SALES_DELIVERY_NOTE_CANCELLED:'L’albarà ja està cancel·lat.',
 SALES_DELIVERY_NOTE_FILTER:'Revisa les dates i els filtres del llistat.',SALES_INVOICE_SELECTION:'Selecciona albarans diferents i revisa’n les versions.',
 SALES_INVOICE_PRICES:'Revisa els preus pendents. Només es poden completar els que no consten a l’albarà.',
 SALES_INVOICE_NOT_CONFIRMED:'Només es poden facturar albarans confirmats.',SALES_INVOICE_CUSTOMER:'Tots els albarans han de pertànyer al mateix client.',
 SALES_INVOICE_ALREADY_LINKED:'L’albarà ja té una factura activa. Consulta-la i anul·la-la abans de tornar a facturar o cancel·lar l’albarà.',
 SALES_INVOICE_UNPRICED:'Completa els preus pendents abans de preparar la factura.',SALES_INVOICE_DATE:'La data de factura no pot ser anterior als albarans.',
 SALES_INVOICE_TOO_MANY_LINES:'La factura supera les 40 línies. Selecciona menys albarans.',SALES_INVOICE_REVIEW_REQUIRED:'Revisa la proposta i marca la confirmació abans de comptabilitzar.',
 SALES_INVOICE_CONTEXT:'La factura ha de conservar el client, el tipus de venda i l’exercici de la proposta.',
 SALES_INVOICE_CHANGED:'L’origen de la proposta ha canviat. Torna a preparar-la des dels albarans.',
 SALES_INVOICE_AMOUNTS_CHANGED:'Els conceptes i imports han de coincidir amb els albarans. Torna a preparar la proposta si has de canviar els preus pendents.',
};
export const salesDeliveryError=cause=>errors[cause?.code]||treasuryError(cause);
