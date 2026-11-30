CREATE TABLE sales_quotes (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,company_id INT UNSIGNED NOT NULL,customer_account_id INT UNSIGNED NOT NULL,
 reference VARCHAR(100) NOT NULL,document_date DATE NOT NULL,valid_until DATE NOT NULL,
 status ENUM('draft','confirmed','accepted','cancelled') NOT NULL DEFAULT 'draft',
 notes VARCHAR(1000) NOT NULL DEFAULT '',cancel_reason VARCHAR(1000) NOT NULL DEFAULT '',
 version INT UNSIGNED NOT NULL DEFAULT 1,created_by VARCHAR(60) NOT NULL,confirmed_by VARCHAR(60) NULL,accepted_by VARCHAR(60) NULL,
 accepted_on DATE NULL,customer_snapshot JSON NULL,issuer_snapshot JSON NULL,
 request_id CHAR(36) CHARACTER SET ascii NOT NULL,request_hash CHAR(64) CHARACTER SET ascii NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
 UNIQUE KEY uq_quote_scope(company_id,id),UNIQUE KEY uq_quote_reference(company_id,reference),UNIQUE KEY uq_quote_request(company_id,request_id),
 INDEX idx_quote_customer(company_id,customer_account_id,status,valid_until),
 FOREIGN KEY(company_id) REFERENCES companies(id),FOREIGN KEY(company_id,customer_account_id) REFERENCES accounts(company_id,id),
 CHECK(valid_until>=document_date),CHECK(accepted_on IS NULL OR (accepted_on>=document_date AND accepted_on<=valid_until)),
 CHECK(status<>'accepted' OR accepted_on IS NOT NULL)
) ENGINE=InnoDB
-- statement
CREATE TABLE sales_quote_lines (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,company_id INT UNSIGNED NOT NULL,document_id INT UNSIGNED NOT NULL,
 position SMALLINT UNSIGNED NOT NULL,item_id INT UNSIGNED NOT NULL,description VARCHAR(300) NOT NULL,
 quantity DECIMAL(20,6) NOT NULL,unit_price DECIMAL(20,6) NOT NULL,
 discount_rate DECIMAL(8,5) NOT NULL DEFAULT 0,tax_rate DECIMAL(5,2) NOT NULL DEFAULT 21,
 UNIQUE KEY uq_quote_line_scope(company_id,id),UNIQUE KEY uq_quote_line_position(company_id,document_id,position),UNIQUE KEY uq_quote_item(company_id,document_id,item_id),
 FOREIGN KEY(company_id,document_id) REFERENCES sales_quotes(company_id,id),FOREIGN KEY(company_id,item_id) REFERENCES purchase_items(company_id,id),
 CHECK(quantity>0),CHECK(unit_price>=0),CHECK(discount_rate>=0 AND discount_rate<=100),CHECK(tax_rate>=0 AND tax_rate<=100)
) ENGINE=InnoDB
