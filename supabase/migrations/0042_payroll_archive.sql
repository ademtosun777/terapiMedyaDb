create table public.payroll_records (
  id bigint generated always as identity primary key,
  team_member_id int references public.team_members(id) on delete set null,
  employee_name text not null check (trim(employee_name) <> ''),
  position text,
  period date not null check (extract(day from period) = 1),
  currency char(3) not null references public.currencies(code),
  amount numeric(14,2) not null check (amount > 0),
  insured boolean,
  bank_amount numeric(14,2) check (bank_amount >= 0),
  cash_amount numeric(14,2) check (cash_amount >= 0),
  bonus_amount numeric(14,2) check (bonus_amount >= 0),
  notes text,
  source_year smallint,
  source_row int,
  unique (source_year, source_row, period),
  check ((source_year is null) = (source_row is null)),
  check (coalesce(bank_amount, 0) + coalesce(cash_amount, 0) <= amount),
  check (coalesce(bonus_amount, 0) <= amount)
);
create index payroll_records_by_period on public.payroll_records (period desc, id desc);
create unique index payroll_entry_one_per_month on public.payroll_records(team_member_id, period, currency)
  where source_year is null and team_member_id is not null;

alter table public.payroll_records enable row level security;
create policy payroll_finance on public.payroll_records for all to authenticated
  using ((select public.current_app_role()) in ('admin', 'muhasebe'))
  with check ((select public.current_app_role()) in ('admin', 'muhasebe'));
