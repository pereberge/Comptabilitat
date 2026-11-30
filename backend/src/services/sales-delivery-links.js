export async function salesNoteTickets(db,companyId,noteId){
 try{const [rows]=await db.execute('SELECT t.id AS ticket_id,t.reference,t.document_date,t.status,l.source_version,l.source_hash FROM sales_ticket_delivery_notes l JOIN sales_tickets t ON t.company_id=l.company_id AND t.id=l.ticket_id WHERE l.company_id=? AND l.note_id=? ORDER BY l.position',[companyId,noteId]);return rows;}
 catch(error){if(error.code==='ER_NO_SUCH_TABLE')return [];throw error;}
}
export async function salesNoteInvoices(db,companyId,noteId){
 try{const [rows]=await db.execute(`SELECT i.id AS invoice_id,i.reference,i.invoice_date,i.status,l.source_version,l.source_hash
  FROM sales_delivery_note_invoices l JOIN trade_invoices i ON i.company_id=l.company_id AND i.id=l.invoice_id
  WHERE l.company_id=? AND l.note_id=? ORDER BY l.id`,[companyId,noteId]);return rows;}
 catch(error){if(error.code==='ER_NO_SUCH_TABLE')return [];throw error;}
}
export async function salesInvoiceNotes(db,companyId,invoiceId){
 try{const [rows]=await db.execute(`SELECT n.id AS note_id,n.reference,n.document_date,n.status,l.source_version,l.source_hash
  FROM sales_delivery_note_invoices l JOIN sales_delivery_notes n ON n.company_id=l.company_id AND n.id=l.note_id
  WHERE l.company_id=? AND l.invoice_id=? ORDER BY n.document_date,n.id`,[companyId,invoiceId]);return rows;}
 catch(error){if(error.code==='ER_NO_SUCH_TABLE')return [];throw error;}
}
