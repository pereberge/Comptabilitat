// One identity for display separators, uniqueness checks and schema names.
export const normalizeCompanyTaxId=value=>String(value||'').replace(/[\s./-]/g,'').toUpperCase();
