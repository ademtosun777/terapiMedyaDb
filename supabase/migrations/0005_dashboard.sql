-- Numbers for the "Genel Bakış" screen, computed in the database in one call.
-- Amounts are converted to TRY with each record's own fx_rate. p_entity = null means both companies.

create or replace function dashboard_summary(p_period date, p_entity int default null)
returns jsonb
language sql stable security invoker as $$
  with o as (
    select o.*, coalesce(o.period, date_trunc('month', o.order_date)::date) as m
    from orders o where p_entity is null or o.entity_id = p_entity
  ),
  p as (
    select p.*, date_trunc('month', p.payment_date)::date as m
    from payments p where p_entity is null or p.entity_id = p_entity
  ),
  e as (
    select e.*, date_trunc('month', e.expense_date)::date as m
    from expenses e where p_entity is null or e.entity_id = p_entity
  ),
  months as (
    select generate_series(p_period - interval '11 months', p_period, interval '1 month')::date as m
  ),
  open_orders as (
    select o.company_id, o.currency, o.fx_rate, o.due_date_effective, b.remaining
    from o join order_balances b on b.order_id = o.id
    where b.remaining > 0.05   -- ignore rounding cents
  )
  select jsonb_build_object(
    'billed',    (select coalesce(sum(total * fx_rate), 0) from o where m = p_period),
    'billed_net',(select coalesce(sum(subtotal * fx_rate), 0) from o where m = p_period),
    'cost',      (select coalesce(sum(cost * fx_rate), 0) from o where m = p_period),
    'collected', (select coalesce(sum(amount * fx_rate), 0) from p where m = p_period),
    'expense',   (select coalesce(sum(amount * fx_rate), 0) from e where m = p_period),
    'order_count', (select count(*) from o where m = p_period),
    'receivable', (select coalesce(jsonb_agg(r order by r.currency), '[]') from (
        select currency, sum(remaining) as amount, sum(remaining * fx_rate) as amount_try,
               count(distinct company_id) as companies
        from open_orders group by currency) r),
    'overdue_try', (select coalesce(sum(remaining * fx_rate), 0) from open_orders
                    where due_date_effective < current_date),
    'series', (select jsonb_agg(s order by s.m) from (
        select to_char(mo.m, 'YYYY-MM-DD') as m,
               (select coalesce(sum(subtotal * fx_rate), 0) from o where o.m = mo.m) as billed_net,
               (select coalesce(sum(amount * fx_rate), 0) from p where p.m = mo.m) as collected,
               (select coalesce(sum(amount * fx_rate), 0) from e where e.m = mo.m) as expense
        from months mo) s),
    'debtors', (select coalesce(jsonb_agg(d order by d.amount_try desc), '[]') from (
        select c.id, c.name, oo.currency, sum(oo.remaining) as amount,
               sum(oo.remaining * oo.fx_rate) as amount_try,
               min(oo.due_date_effective) as oldest_due,
               count(*) as orders
        from open_orders oo join companies c on c.id = oo.company_id
        group by c.id, c.name, oo.currency
        order by sum(oo.remaining * oo.fx_rate) desc
        limit 15) d)
  )
$$;
