CREATE TABLE people (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,company_id INT UNSIGNED NOT NULL,
 profile JSON NOT NULL,tax_key VARCHAR(32) CHARACTER SET ascii NULL,version INT UNSIGNED NOT NULL DEFAULT 1,
 request_id CHAR(36) CHARACTER SET ascii NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
 UNIQUE KEY uq_person_scope(company_id,id),UNIQUE KEY uq_person_tax(company_id,tax_key),UNIQUE KEY uq_person_request(company_id,request_id),
 FOREIGN KEY(company_id) REFERENCES companies(id),CHECK(version>0)
) ENGINE=InnoDB
-- statement
CREATE TABLE person_accounts (
 id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,company_id INT UNSIGNED NOT NULL,person_id INT UNSIGNED NOT NULL,account_id INT UNSIGNED NOT NULL,
 UNIQUE KEY uq_person_account_scope(company_id,id),UNIQUE KEY uq_person_account(company_id,account_id),
 FOREIGN KEY(company_id,person_id) REFERENCES people(company_id,id),FOREIGN KEY(company_id,account_id) REFERENCES accounts(company_id,id)
) ENGINE=InnoDB
