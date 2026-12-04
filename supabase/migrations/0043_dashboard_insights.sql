create or replace function public.dashboard_insights(
  p_from date, p_to date, p_entity int default null, p_currency char(3) default null
)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  with scoped_orders as materialized (
    select o.*, greatest(0, least(o.total, b.remaining)) as outstanding
    from orders o join order_balances b on b.order_id = o.id
    where (p_entity is null or o.entity_id = p_entity)
      and (p_currency is null or o.currency = p_currency)
      and (p_from is null or o.order_date >= p_from)
      and (p_to is null or o.order_date <= p_to)
  ), activities as (
    select o.order_date as activity_date, o.currency, o.fx_rate as rate, v.metric, v.amount
    from scoped_orders o cross join lateral (values
      ('revenue', o.subtotal), ('cost', o.cost),
      ('invoiced', case when o.invoice_type <> 'faturasiz' then o.total else 0 end),
      ('non_invoiced', case when o.invoice_type = 'faturasiz' then o.total else 0 end),
      ('paid', o.total - o.outstanding), ('unpaid', o.outstanding),
      ('receivable', case when o.outstanding > 0.05 then o.outstanding else 0 end),
      ('overdue', case when o.outstanding > 0.05 and o.due_date_effective < current_date then o.outstanding else 0 end)
    ) v(metric, amount)
    union all
    select p.payment_date, p.currency, p.fx_rate, 'collected', p.amount
    from payments p where p_entity is null or p.entity_id = p_entity
    union all
    select e.expense_date, e.currency, e.fx_rate, v.metric, v.amount
    from expenses e join lookups l on l.id = e.category_id
    cross join lateral (values ('expense', e.amount), ('salary', case when l.name = 'Maaş' then e.amount else 0 end)) v(metric, amount)
    where p_entity is null or e.entity_id = p_entity
    union all
    select a.period, a.spend_currency,
      fx_rate_for(a.spend_currency, least(current_date, (a.period + interval '1 month - 1 day')::date)),
      'ad_budget', a.spend
    from ad_spends a join subscriptions s on s.id = a.subscription_id
    where p_entity is null or s.entity_id = p_entity
  ), monthly as (
    select date_trunc('month', activity_date)::date as period, currency, metric,
      sum(amount) as amount, sum(amount * rate) as amount_try
    from activities
    where (p_currency is null or currency = p_currency)
      and (p_from is null or activity_date >= case when metric = 'ad_budget' then date_trunc('month', p_from)::date else p_from end)
      and (p_to is null or activity_date <= p_to)
    group by 1, 2, 3
    having sum(amount) <> 0 or sum(amount * rate) <> 0
  ), customer_rank as (
    select c.id, c.name, count(*) as orders,
      sum(o.subtotal * case when p_currency is null then o.fx_rate else 1 end) as revenue,
      sum((o.subtotal - o.cost) * case when p_currency is null then o.fx_rate else 1 end) as profit
    from scoped_orders o join companies c on c.id = o.company_id group by c.id, c.name
  ), service_rank as (
    select s.id, s.name, count(*) as orders,
      sum(o.subtotal * case when p_currency is null then o.fx_rate else 1 end) as revenue,
      sum((o.subtotal - o.cost) * case when p_currency is null then o.fx_rate else 1 end) as profit
    from scoped_orders o join services s on s.id = o.service_id group by s.id, s.name
    order by profit desc, s.id limit 15
  ), debtors as (
    select c.id, c.name, count(*) as orders, min(o.due_date_effective) as oldest_due,
      sum(o.outstanding * case when p_currency is null then o.fx_rate else 1 end) as amount
    from scoped_orders o join companies c on c.id = o.company_id where o.outstanding > 0.05
    group by c.id, c.name order by amount desc, c.id limit 15
  )
  select jsonb_build_object(
    'active_team', (select count(*) from team_members where active),
    'customer_count', (select count(*) from companies c where p_entity is null
      or exists (select from orders o where o.company_id = c.id and o.entity_id = p_entity)
      or exists (select from subscriptions s where s.company_id = c.id and s.entity_id = p_entity)),
    'subscriber_count', (select count(distinct company_id) from subscriptions
      where status = 'active' and start_date <= current_date
        and (end_date is null or end_date >= current_date)
        and (p_entity is null or entity_id = p_entity)),
    'order_count', (select count(*) from scoped_orders),
    'unpaid_count', (select count(*) from scoped_orders where outstanding > 0.05),
    'debtor_count', (select count(distinct company_id) from scoped_orders where outstanding > 0.05),
    'monthly', coalesce((select jsonb_agg(m order by period, currency, metric) from monthly m), '[]'::jsonb),
    'customers_revenue', coalesce((select jsonb_agg(r order by revenue desc, id)
      from (select * from customer_rank order by revenue desc, id limit 15) r), '[]'::jsonb),
    'customers_profit', coalesce((select jsonb_agg(r order by profit desc, id)
      from (select * from customer_rank order by profit desc, id limit 15) r), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(r order by profit desc, id) from service_rank r), '[]'::jsonb),
    'debtors', coalesce((select jsonb_agg(d order by amount desc, id) from debtors d), '[]'::jsonb)
  )
$$;
