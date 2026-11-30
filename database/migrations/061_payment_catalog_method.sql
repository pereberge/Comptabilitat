ALTER TABLE general_payment_methods
 ADD COLUMN method VARCHAR(20) NOT NULL DEFAULT 'other',
 ADD CONSTRAINT chk_general_payment_method CHECK (method IN ('transfer','direct_debit','cash','card','other'));
-- statement
UPDATE general_payment_methods SET method=LOWER(code)
 WHERE code IN ('TRANSFER','DIRECT_DEBIT','CASH','CARD','OTHER')
