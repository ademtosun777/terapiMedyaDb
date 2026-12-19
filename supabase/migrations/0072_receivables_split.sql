-- Open receivables split into cash ("elden") and invoiced ("faturalı"), per company and currency.
-- Orders covered by a collection plan follow the plan's split (cash part vs. ad + remainder parts);
-- every other open order follows its own invoice type (faturasız = cash, faturalı/tevkifatlı = invoiced).
create or replace function public.receivables_split()
returns table (company_id int, company text, entity_id int, currency text, cash numeric, invoiced numeric, oldest_due date, overdue numeric)
language sql stable set search_path = public, pg_temp as $$
  with plans as (
    select p.id, p.company_id, p.entity_id, p.period, p.normal_target,
           least(greatest(v.cash_amount - v.cash_paid, 0), greatest(v.remaining, 0)) as cash_open,
           greatest(v.remaining, 0) as open
    from collection_plans p join collection_plan_overview v on v.id = p.id
  ),
  open_orders as (
    select o.id, o.company_id, o.entity_id, o.currency::text as currency, o.invoice_type, b.remaining,
           o.due_date_effective as due,
           exists (select 1 from plans p where p.company_id = o.company_id and p.entity_id = o.entity_id and o.currency = 'TRY'
             and ((p.normal_target is null and o.period = p.period and o.billing_run_id is not null)
               or (p.normal_target is not null and coalesce(o.period, date_trunc('month', o.order_date)::date) = p.period))) as planned
    from orders o join order_balances b on b.order_id = o.id
    where b.remaining > 0.005
  ),
  parts as (
    select company_id, entity_id, currency,
           case when invoice_type = 'faturasiz' then remaining else 0 end as cash,
           case when invoice_type = 'faturasiz' then 0 else remaining end as invoiced,
           due, case when due < current_date then remaining else 0 end as overdue
    from open_orders where not planned
    union all
    select company_id, entity_id, 'TRY', cash_open, open - cash_open, null, 0
    from plans where open > 0.005
    union all
    select company_id, entity_id, currency, 0, 0, due, case when due < current_date then remaining else 0 end
    from open_orders where planned
  )
  select x.company_id, c.name, x.entity_id, x.currency, round(sum(x.cash), 2), round(sum(x.invoiced), 2), min(x.due), round(sum(x.overdue), 2)
  from parts x join companies c on c.id = x.company_id
  group by x.company_id, c.name, x.entity_id, x.currency
  having sum(x.cash) + sum(x.invoiced) >= 1
$$;
grant execute on function public.receivables_split() to authenticated;
