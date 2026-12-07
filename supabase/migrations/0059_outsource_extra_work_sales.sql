alter table public.outsource_costs
  add column sale_amount numeric(14,2)
  check (sale_amount is null or (kind = 'project' and sale_amount >= 0));
