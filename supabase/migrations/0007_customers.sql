-- Müşteriler list and cari kart, plus defaults for payments entered in the app.

-- ───────────────────────── Payments entered in the app ─────────────────────────
-- Who entered it, and the TRY rate of the day for foreign currency.
create or replace function payments_defaults() returns trigger
language plpgsql as $$
begin
  new.created_by := coalesce(new.created_by, auth.uid());
  if new.currency <> 'TRY' and coalesce(new.fx_rate, 1) = 1 then
    new.fx_rate := fx_rate_for(new.currency, new.payment_date);
  end if;
  return new;
end $$;

drop trigger if exists payments_defaults on payments;
create trigger payments_defaults before insert on payments
  for each row execute function payments_defaults();

-- ───────────────────────── Müşteriler list ─────────────────────────
-- One row per company with what it owes (TRY equivalent), overdue part, advance,
-- running subscriptions and last order date.
create or replace function companies_overview()
returns table (
  id int, name text, sector text, city text, country text,
  active_subscriptions int, open_try numeric, overdue_try numeric, advance_try numeric,
  open_by_currency jsonb, last_order date
)
language sql stable security invoker as $$
  with open_orders as (
    select o.company_id, o.currency, o.fx_rate, o.due_date_effective, b.remaining
    from orders o join order_balances b on b.order_id = o.id
    where b.remaining > 0.05
  ),
  open_sum as (
    select company_id,
           sum(remaining * fx_rate) as open_try,
           sum(remaining * fx_rate) filter (where due_date_effective < current_date) as overdue_try
    from open_orders group by company_id
  ),
  open_cur as (
    select company_id, jsonb_object_agg(currency, amount) as by_cur
    from (select company_id, currency, sum(remaining) amount from open_orders group by 1, 2) x
    group by company_id
  ),
  adv as (
    select u.company_id, sum(u.unallocated * p.fx_rate) as advance_try
    from payment_unallocated u join payments p on p.id = u.payment_id
    where u.unallocated > 0.05 group by u.company_id
  )
  select c.id, c.name, s.name, ci.name, co.name,
         (select count(*)::int from subscriptions x where x.company_id = c.id and x.status = 'active'),
         coalesce(os.open_try, 0), coalesce(os.overdue_try, 0), coalesce(a.advance_try, 0),
         coalesce(oc.by_cur, '{}'),
         (select max(order_date) from orders o where o.company_id = c.id)
  from companies c
  left join lookups s  on s.id = c.sector_id
  left join lookups ci on ci.id = c.city_id
  left join lookups co on co.id = c.country_id
  left join open_sum os on os.company_id = c.id
  left join open_cur oc on oc.company_id = c.id
  left join adv a on a.company_id = c.id
$$;

-- ───────────────────────── Cari kart ─────────────────────────
-- Everything the customer card shows, in one call.
create or replace function company_statement(p_company int)
returns jsonb
language sql stable security invoker as $$
  select jsonb_build_object(
    'company', (select to_jsonb(x) from (
        select c.id, c.name, c.website, c.notes, c.since, c.legacy_cid,
               s.name as sector, ci.name as city, co.name as country
        from companies c
        left join lookups s  on s.id = c.sector_id
        left join lookups ci on ci.id = c.city_id
        left join lookups co on co.id = c.country_id
        where c.id = p_company) x),
    'contacts', (select coalesce(jsonb_agg(x order by x.is_primary desc, x.full_name), '[]') from (
        select k.full_name, k.phone, k.email, cc.is_primary
        from company_contacts cc join contacts k on k.id = cc.contact_id
        where cc.company_id = p_company) x),
    -- Every currency the customer has orders or an advance in.
    'balances', (select coalesce(jsonb_agg(x order by x.currency), '[]') from (
        select cur.currency,
               coalesce(sum(b.total), 0) billed, coalesce(sum(b.paid), 0) paid,
               sum(b.remaining) filter (where b.remaining > 0.05) as remaining,
               sum(b.remaining) filter (where b.remaining > 0.05 and o.due_date_effective < current_date) as overdue,
               (select coalesce(sum(u.unallocated), 0) from payment_unallocated u
                 where u.company_id = p_company and u.currency = cur.currency and u.unallocated > 0.05) as advance
        from (select currency from orders where company_id = p_company
              union select currency from payment_unallocated where company_id = p_company and unallocated > 0.05) cur
        left join orders o on o.company_id = p_company and o.currency = cur.currency
        left join order_balances b on b.order_id = o.id
        group by cur.currency) x),
    'subscriptions', (select coalesce(jsonb_agg(x order by x.kind desc, x.service), '[]') from (
        select s.id, v.name as service, v.kind, s.currency, s.unit_price, s.ads_pricing, s.ratio, s.min_fee,
               s.invoice_type, s.start_date, s.end_date, s.status, t.full_name as responsible
        from subscriptions s join services v on v.id = s.service_id
        left join team_members t on t.id = s.responsible_id
        where s.company_id = p_company and s.status <> 'ended') x),
    'orders', (select coalesce(jsonb_agg(x order by x.order_date desc, x.id desc), '[]') from (
        select o.id, o.legacy_id, o.order_date, o.due_date_effective as due_date, o.period, v.name as service,
               o.project, o.currency, o.subtotal, o.tax, o.total, o.invoice_type,
               b.paid, b.remaining, o.notes, t.full_name as responsible
        from orders o join services v on v.id = o.service_id
        join order_balances b on b.order_id = o.id
        left join team_members t on t.id = o.responsible_id
        where o.company_id = p_company) x),
    'payments', (select coalesce(jsonb_agg(x order by x.payment_date desc, x.id desc), '[]') from (
        select p.id, p.payment_date, p.currency, p.amount, p.notes, p.is_legacy, a.name as account,
               coalesce((select sum(pa.amount) from payment_allocations pa where pa.payment_id = p.id), 0) as allocated
        from payments p left join accounts a on a.id = p.account_id
        where p.company_id = p_company) x)
  )
$$;
