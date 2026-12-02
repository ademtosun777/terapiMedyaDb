-- The old customer numbers (CID) from Google Sheets are no longer needed: every link
-- (orders, payments, subscriptions, contacts) uses the app's own company id, checked on
-- 2026-12-03 (no orphans, ids unique). The statement shows the app's customer number instead.
-- A full backup was taken first (scripts/db/backup.mjs). Order numbers (orders.legacy_id) stay:
-- customers know them from earlier statements.

create or replace function company_statement(p_company int)
returns jsonb
language sql stable security invoker as $$
  select jsonb_build_object(
    'company', (select to_jsonb(x) from (
        select c.id, c.name, c.website, c.notes, c.since, c.active,
               c.legal_name, c.tax_number, c.tax_office, c.address, c.e_invoice, c.e_archive,
               (select min(order_date) from orders o where o.company_id = c.id) as first_order,
               c.sector_id, c.country_id, c.city_id,
               s.name as sector, ci.name as city, co.name as country
        from companies c
        left join lookups s  on s.id = c.sector_id
        left join lookups ci on ci.id = c.city_id
        left join lookups co on co.id = c.country_id
        where c.id = p_company) x),
    'contacts', (select coalesce(jsonb_agg(x order by x.is_primary desc, x.full_name), '[]') from (
        select k.id, k.full_name, k.phone, k.email, k.notes, cc.is_primary,
               (select count(*) from company_contacts o where o.contact_id = k.id) as company_count
        from company_contacts cc join contacts k on k.id = cc.contact_id
        where cc.company_id = p_company) x),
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
    'subscriptions', (select coalesce(jsonb_agg(x order by x.status = 'ended', x.kind desc, x.service), '[]') from (
        select s.id, s.service_id, v.name as service, v.kind, s.currency, s.entity_id, s.unit_price, s.ads_pricing,
               s.ratio, s.min_fee, s.invoice_type, s.cost, s.responsible_id, s.start_date, s.end_date, s.status,
               s.notes, t.full_name as responsible,
               (select max(period) from orders o where o.subscription_id = s.id) as last_billed
        from subscriptions s join services v on v.id = s.service_id
        left join team_members t on t.id = s.responsible_id
        where s.company_id = p_company) x),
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

create or replace function debt_statement(p_company int, p_all boolean default false,
                                          p_from date default null, p_to date default null)
returns jsonb
language sql stable security invoker as $$
  with o as (
    select o.*, b.paid, b.remaining
    from orders o join order_balances b on b.order_id = o.id
    where o.company_id = p_company
      and (p_all or b.remaining > 0.05)
      and (p_from is null or o.order_date >= p_from)
      and (p_to is null or o.order_date <= p_to)
  )
  select jsonb_build_object(
    'company', (select to_jsonb(x) from (
        select c.id, c.name, c.legal_name, c.tax_number, c.tax_office, c.address,
               ci.name as city, co.name as country,
               (select k.full_name from company_contacts cc join contacts k on k.id = cc.contact_id
                 where cc.company_id = c.id order by cc.is_primary desc, k.id limit 1) as contact
        from companies c
        left join lookups ci on ci.id = c.city_id
        left join lookups co on co.id = c.country_id
        where c.id = p_company) x),
    'orders', (select coalesce(jsonb_agg(x order by x.order_date, x.id), '[]') from (
        select o.id, coalesce(o.legacy_id, o.id) as number, o.order_date, o.due_date_effective as due_date,
               v.name as service, o.project, o.notes, t.full_name as responsible, o.currency,
               o.quantity, o.unit_price, o.subtotal, o.tax_rate, o.tax, o.total, o.paid, o.remaining,
               o.entity_id, o.invoice_type
        from o join services v on v.id = o.service_id
        left join team_members t on t.id = o.responsible_id) x),
    'totals', (select coalesce(jsonb_agg(x order by x.currency), '[]') from (
        select currency, count(*) as n, sum(subtotal) subtotal, sum(tax) tax, sum(total) total,
               sum(paid) paid, sum(remaining) filter (where remaining > 0.05) as remaining,
               sum(remaining) filter (where remaining > 0.05 and due_date_effective < current_date) as overdue
        from o group by currency) x),
    'advance', (select coalesce(jsonb_agg(x order by x.currency), '[]') from (
        select currency, sum(unallocated) amount from payment_unallocated
        where company_id = p_company and unallocated > 0.05 group by currency) x),
    'entities', (select coalesce(jsonb_agg(x order by x.id), '[]') from (
        select e.id, e.name, e.legal_name, e.bank_name, e.iban, e.account_no
        from entities e where e.id in (select entity_id from o) or e.name = 'Terapi Medya') x)
  )
$$;

drop table if exists company_legacy_ids;
alter table companies drop column if exists legacy_cid;
