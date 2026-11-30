CREATE TABLE sales_delivery_note_invoices (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,company_id INT UNSIGNED NOT NULL,
 note_id INT UNSIGNED NOT NULL,invoice_id INT UNSIGNED NOT NULL,
 source_version INT UNSIGNED NOT NULL,source_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 invoice_lines JSON NOT NULL,created_by VARCHAR(60) NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY uq_sales_delivery_invoice_scope(company_id,id),
 UNIQUE KEY uq_sales_delivery_invoice(company_id,note_id,invoice_id),
 INDEX idx_sales_delivery_invoice_target(company_id,invoice_id),
 FOREIGN KEY(company_id,note_id) REFERENCES sales_delivery_notes(company_id,id),
 FOREIGN KEY(company_id,invoice_id) REFERENCES trade_invoices(company_id,id),
 CHECK(source_version>0)
) ENGINE=InnoDB
