ALTER TABLE purchase_items
 ADD COLUMN sales_price DECIMAL(20,6) NULL DEFAULT NULL,
 ADD CONSTRAINT chk_article_sales_price CHECK (sales_price IS NULL OR sales_price>=0)
