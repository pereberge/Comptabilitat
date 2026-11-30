import {api} from './accounting.js';
import {deliveryResponse,downloadDeliveryFile,invoiceDeliveryError} from './invoice-delivery.js';
import {treasuryError} from '../locales/treasury.js';
export const documentListApi=(kind,filters)=>api('/document-lists/'+kind+'?'+new URLSearchParams(filters),{timeoutMs:60000});
export async function documentListPdf(kind,report){const file=await deliveryResponse('/document-lists/'+kind+'/pdf?'+new URLSearchParams({...report.filters,fingerprint:report.fingerprint}));return downloadDeliveryFile(file.body,file.filename||'llistat.pdf');}
export async function documentListEmail(kind,report,form){const file=await deliveryResponse('/document-lists/'+kind+'/email-draft',{method:'POST',body:{...form,filters:report.filters,fingerprint:report.fingerprint}});return downloadDeliveryFile(file.body,file.filename||'llistat.eml');}
export const documentListError=cause=>({DOCUMENT_LIST_FILTER:'Revisa les dates i els filtres del llistat.',DOCUMENT_LIST_CHANGED:'Els documents han canviat. Actualitza el llistat abans de descarregar-lo o preparar el correu.',DOCUMENT_LIST_TOO_LARGE:'Hi ha més de 5.000 documents. Acota els filtres per preparar el llistat complet.',DOCUMENT_LIST_EMPTY:'No hi ha documents amb aquests filtres.'})[cause?.code]||(cause?.code?.startsWith('INVOICE_')?invoiceDeliveryError(cause):treasuryError(cause));
