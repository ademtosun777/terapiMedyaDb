-- Numbers for the "Genel Bakış" screen, computed in the database in one call.
-- Amounts are converted to TRY with each record's own fx_rate. p_entity = null means both companies.

create or replace function dashboard_summary_range(p_from date, p_to date, p_entity int default null)
returns jsonb
language sql stable security invoker as $$
  with o as (
    select o.*, o.order_date as activity_date
    from orders o where p_entity is null or o.entity_id = p_entity
  ),
  p as (
    select p.*, p.payment_date as activity_date
    from payments p where p_entity is null or p.entity_id = p_entity
  ),
  e as (
    select e.*, e.expense_date as activity_date
    from expenses e where p_entity is null or e.entity_id = p_entity
  ),
  open_orders as (
    select o.company_id, o.currency, o.fx_rate, o.due_date_effective, b.remaining
    from o join order_balances b on b.order_id = o.id
    where b.remaining > 0.05   -- ignore rounding cents
  )
  select jsonb_build_object(
    'active_team', (select count(*) from team_members where active),
    'customer_count', (select count(*) from companies),
    'subscriber_count', (select count(distinct company_id) from subscriptions
                          where status = 'active' and (p_entity is null or entity_id = p_entity)
                            and start_date <= current_date and (end_date is null or end_date >= current_date)),
    'unpaid_count', (select count(*) from open_orders),
    'debtor_count', (select count(distinct company_id) from open_orders),
    'billed',    (select coalesce(sum(total * fx_rate), 0) from o where (p_from is null or activity_date >= p_from) and (p_to is null or activity_date <= p_to)),
    'billed_net',(select coalesce(sum(subtotal * fx_rate), 0) from o where (p_from is null or activity_date >= p_from) and (p_to is null or activity_date <= p_to)),
    'cost',      (select coalesce(sum(cost * fx_rate), 0) from o where (p_from is null or activity_date >= p_from) and (p_to is null or activity_date <= p_to)),
    'collected', (select coalesce(sum(amount * fx_rate), 0) from p where (p_from is null or activity_date >= p_from) and (p_to is null or activity_date <= p_to)),
    'expense',   (select coalesce(sum(amount * fx_rate), 0) from e where (p_from is null or activity_date >= p_from) and (p_to is null or activity_date <= p_to)),
    'order_count', (select count(*) from o where (p_from is null or activity_date >= p_from) and (p_to is null or activity_date <= p_to)),
    'receivable', (select coalesce(jsonb_agg(r order by r.currency), '[]') from (
        select currency, sum(remaining) as amount, sum(remaining * fx_rate) as amount_try,
               count(distinct company_id) as companies
        from open_orders group by currency) r),
    'overdue_try', (select coalesce(sum(remaining * fx_rate), 0) from open_orders
                    where due_date_effective < current_date),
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
