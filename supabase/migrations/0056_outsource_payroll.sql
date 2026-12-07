create table public.outsource_vendors (
  id bigint generated always as identity primary key,
  name text not null unique check (btrim(name) <> ''),
  team_member_id int unique references public.team_members(id) on delete set null
);

create table public.outsource_costs (
  id bigint generated always as identity primary key,
  vendor_id bigint not null references public.outsource_vendors(id),
  period date not null check (isfinite(period) and extract(day from period) = 1),
  project text not null check (btrim(project) <> ''),
  kind text not null check (kind in ('recurring', 'project')),
  subscription_id int references public.subscriptions(id) on delete set null,
  currency char(3) not null references public.currencies(code),
  amount numeric(14,2) not null check (amount > 0),
  unique (vendor_id, period, project, kind, currency)
);

create index outsource_costs_by_period on public.outsource_costs(period, vendor_id);

alter table public.outsource_vendors enable row level security;
alter table public.outsource_costs enable row level security;
create policy outsource_vendors_finance on public.outsource_vendors for all to authenticated
  using ((select current_app_role()) in ('admin','muhasebe'))
  with check ((select current_app_role()) in ('admin','muhasebe'));
create policy outsource_costs_finance on public.outsource_costs for all to authenticated
  using ((select current_app_role()) in ('admin','muhasebe'))
  with check ((select current_app_role()) in ('admin','muhasebe'));

create view public.outsource_payroll_records with (security_invoker = true) as
select v.id as vendor_id, p.id as payroll_id, p.period, p.currency, p.amount,
  case when p.payment_method is not null then
    least(p.amount, coalesce((
      select sum(pp.credited + pp.settlement_delta)
      from public.payroll_payments pp where pp.payroll_id = p.id and pp.component <> 'sgk'
    ), 0))
  when p.source_year is not null then p.amount
  else 0 end as paid
from public.outsource_vendors v
join public.payroll_records p on p.team_member_id = v.team_member_id;

revoke all on public.outsource_vendors, public.outsource_costs, public.outsource_payroll_records from public, anon;
grant select, insert, update on public.outsource_vendors, public.outsource_costs to authenticated;
grant select on public.outsource_payroll_records to authenticated;
