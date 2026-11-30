ALTER TABLE companies
 ADD COLUMN delivery_notes_enabled BOOLEAN NOT NULL DEFAULT FALSE,
 ADD COLUMN sales_tickets_enabled BOOLEAN NOT NULL DEFAULT FALSE,
 ADD CONSTRAINT chk_company_sales_features CHECK (sales_tickets_enabled=FALSE OR delivery_notes_enabled=TRUE)
-- statement
UPDATE companies c SET delivery_notes_enabled=TRUE
 WHERE EXISTS(SELECT 1 FROM purchase_receipts p WHERE p.company_id=c.id)
 OR EXISTS(SELECT 1 FROM sales_delivery_notes n WHERE n.company_id=c.id)
 OR EXISTS(SELECT 1 FROM sales_tickets t WHERE t.company_id=c.id)
-- statement
UPDATE companies c SET sales_tickets_enabled=TRUE
 WHERE EXISTS(SELECT 1 FROM sales_tickets t WHERE t.company_id=c.id)
