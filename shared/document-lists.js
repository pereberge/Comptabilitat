export const documentListTitles={factures:'Factures',albarans:'Albarans',tiquets:'Tiquets'};
export const documentSources={invoice:'Factura',proposal:'Proposta de factura',purchase_invoice:'Factura de compra',sale_note:'Albarà de venda',purchase_note:'Albarà de compra',ticket:'Tiquet de venda'};
export const documentStates={draft:'Esborrany',confirmed:'Confirmat',cancelled:'Cancel·lat',posted:'Comptabilitzat',void:'Anul·lat'};
export const listColumns=['Tipus','Número','Data','Client / proveïdor','NIF','Compte','Estat','Import'];
export const documentType=row=>documentSources[row.source]+(['invoice','proposal'].includes(row.source)?' · '+(row.direction==='issued'?'Venda':'Compra'):'');
export function documentListCells(row){return [documentType(row),row.reference||row.source_name||'Sense número',row.document_date||'',row.party_name||'Pendent',row.party_tax_id||'',row.party_code||'',documentStates[row.status]||row.status,row.total_amount??'—'];}
