ALTER TABLE purchase_items
 ADD COLUMN tax_rate DECIMAL(5,2) NOT NULL DEFAULT 21.00,
 ADD CONSTRAINT chk_article_tax_rate CHECK (tax_rate>=0 AND tax_rate<=100)
