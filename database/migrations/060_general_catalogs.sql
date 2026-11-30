CREATE TABLE general_payment_methods (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 code VARCHAR(20) NOT NULL,
 description VARCHAR(200) NOT NULL,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_general_payment_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- statement
CREATE TABLE general_payment_terms (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 code VARCHAR(20) NOT NULL,
 days SMALLINT UNSIGNED NOT NULL,
 description VARCHAR(200) NOT NULL,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_general_terms_code (code),
 CONSTRAINT chk_general_terms_days CHECK (days<=3650)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- statement
CREATE TABLE general_postal_codes (
 id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 postal_code VARCHAR(20) NOT NULL,
 city VARCHAR(100) NOT NULL,
 province VARCHAR(100) NOT NULL DEFAULT '',
 country VARCHAR(100) NOT NULL,
 version INT UNSIGNED NOT NULL DEFAULT 1,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_general_postal_place (country,postal_code,city),
 KEY idx_general_postal_city (city,postal_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
-- statement
INSERT INTO general_payment_methods(code,description) VALUES
 ('TRANSFER','Transferència'),('DIRECT_DEBIT','Domiciliació bancària'),
 ('CASH','Efectiu'),('CARD','Targeta'),('OTHER','Altres');
-- statement
INSERT INTO general_payment_terms(code,days,description) VALUES
 ('COMPTAT',0,'Al comptat'),('30D',30,'A 30 dies'),('60D',60,'A 60 dies'),('90D',90,'A 90 dies')
