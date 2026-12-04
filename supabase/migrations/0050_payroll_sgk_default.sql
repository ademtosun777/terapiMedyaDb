alter table public.payroll_settings
  add column sgk_cost numeric(14,2) not null default 0 check (sgk_cost >= 0);
