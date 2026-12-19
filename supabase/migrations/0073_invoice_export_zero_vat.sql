-- Invoices to foreign companies: invoiced, but 0% VAT (export of services).
-- invoice_tax_rate() already returns 0 for anything not faturali/tevkifatli, and every report that
-- treats "not invoiced" checks for 'faturasiz', so the new type counts as invoiced with no VAT.
alter type public.invoice_type add value if not exists 'ihracat';
