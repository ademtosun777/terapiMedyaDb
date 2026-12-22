-- Müşteriye dönüştürülen web talebi, açılan müşteri kartına bağlanır. Müşteri silinirse talep kalır.
alter table public.web_leads add column if not exists company_id bigint references public.companies(id) on delete set null;
create index if not exists web_leads_company_idx on public.web_leads (company_id);
