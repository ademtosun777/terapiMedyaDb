-- Admin panel lists (Tanımlar) and customer sources.
--  * new lookup type customer_source (Referans, Sosyal Medya, Google Ads, Meta Ads, Organik Arama,
--    Doğrudan İletişim, Diğer); every existing customer starts as Referans;
--  * muhasebe may add and edit list values, only admin may delete (a value in use cannot be
--    deleted anyway, it can be made passive);
--  * the customer list gets the source, whether the customer is invoiced (their latest order),
--    and order / payment counts.

alter table lookups drop constraint if exists lookups_type_check;
alter table lookups add constraint lookups_type_check
  check (type in ('country', 'city', 'sector', 'department', 'expense_type', 'expense_category', 'customer_source'));

insert into lookups (type, name, name_en, sort_order)
select 'customer_source', v.name, v.name_en, v.ord
from (values ('Referans', 'Referral', 1), ('Sosyal Medya', 'Social media', 2), ('Google Ads', 'Google Ads', 3),
             ('Meta Ads', 'Meta Ads', 4), ('Organik Arama', 'Organic search', 5),
             ('Doğrudan İletişim', 'Direct contact', 6), ('Diğer', 'Other', 7)) v(name, name_en, ord)
where not exists (select 1 from lookups l where l.type = 'customer_source' and l.name = v.name);

alter table companies add column if not exists source_id int references lookups(id) on delete restrict;
update companies set source_id = (select id from lookups where type = 'customer_source' and name = 'Referans')
where source_id is null;

-- Writes: admin + muhasebe insert/update, admin delete.
do $$
declare t text;
begin
  foreach t in array array['lookups', 'services'] loop
    execute format('drop policy if exists %I on %I', t || '_finance_write', t);
    execute format('drop policy if exists %I on %I', t || '_insert', t);
    execute format('drop policy if exists %I on %I', t || '_update', t);
    execute format('drop policy if exists %I on %I', t || '_delete', t);
    execute format($p$create policy %I on %I for insert to authenticated with check ((select current_app_role()) in ('admin','muhasebe'))$p$, t || '_insert', t);
    execute format($p$create policy %I on %I for update to authenticated using ((select current_app_role()) in ('admin','muhasebe')) with check ((select current_app_role()) in ('admin','muhasebe'))$p$, t || '_update', t);
    execute format($p$create policy %I on %I for delete to authenticated using ((select current_app_role()) = 'admin')$p$, t || '_delete', t);
  end loop;
end $$;

-- How often each list value is used (the admin page shows it and offers delete only when 0).
create or replace function lookup_usage()
returns table (id int, used bigint)
language sql stable security invoker as $$
  select l.id,
         (select count(*) from lookups k where k.parent_id = l.id)
       + (select count(*) from companies c where l.id in (c.sector_id, c.country_id, c.city_id, c.source_id))
       + (select count(*) from team_members t where t.department_id = l.id)
       + (select count(*) from expenses e where e.category_id = l.id)
       + (select count(*) from entities e where e.country_id = l.id)
  from lookups l
$$;

create or replace function service_usage()
returns table (id int, used bigint)
language sql stable security invoker as $$
  select s.id, (select count(*) from orders o where o.service_id = s.id)
             + (select count(*) from subscriptions x where x.service_id = s.id)
  from services s
$$;

create or replace function company_statement(p_company int)
returns jsonb
language sql stable security invoker as $$
  select jsonb_build_object(
    'company', (select to_jsonb(x) from (
        select c.id, c.name, c.website, c.notes, c.since, c.active,
               c.legal_name, c.tax_number, c.tax_office, c.address, c.e_invoice, c.e_archive,
               (select min(order_date) from orders o where o.company_id = c.id) as first_order,
               c.sector_id, c.country_id, c.city_id, c.source_id,
               s.name as sector, ci.name as city, co.name as country, src.name as source
        from companies c
        left join lookups s  on s.id = c.sector_id
        left join lookups ci on ci.id = c.city_id
        left join lookups co on co.id = c.country_id
        left join lookups src on src.id = c.source_id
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

-- Customer list: + source, invoiced (by the latest order), order / payment counts, last payment.
drop function if exists companies_overview();
create function companies_overview()
returns table (
  id int, name text, legal_name text, sector text, city text, country text, active boolean,
  contacts text, active_subscriptions int, open_try numeric, overdue_try numeric, advance_try numeric,
  open_by_currency jsonb, last_order date, has_records boolean,
  source_id int, source text, invoice_type invoice_type, order_count int, payment_count int, last_payment date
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
  ),
  people as (
    select cc.company_id, string_agg(k.full_name, ', ' order by cc.is_primary desc, k.full_name) as names
    from company_contacts cc join contacts k on k.id = cc.contact_id group by cc.company_id
  ),
  ord as (
    select company_id, count(*)::int n, max(order_date) last_order,
           (array_agg(invoice_type order by order_date desc, id desc))[1] as last_invoice
    from orders group by company_id
  ),
  pay as (
    select company_id, count(*)::int n, max(payment_date) last_payment from payments group by company_id
  )
  select c.id, c.name, c.legal_name, s.name, ci.name, co.name, c.active, pe.names,
         (select count(*)::int from subscriptions x where x.company_id = c.id and x.status = 'active'),
         coalesce(os.open_try, 0), coalesce(os.overdue_try, 0), coalesce(a.advance_try, 0),
         coalesce(oc.by_cur, '{}'),
         od.last_order,
         od.n is not null or pa.n is not null
           or exists (select 1 from subscriptions x where x.company_id = c.id),
         c.source_id, src.name, od.last_invoice, coalesce(od.n, 0), coalesce(pa.n, 0), pa.last_payment
  from companies c
  left join lookups s   on s.id = c.sector_id
  left join lookups ci  on ci.id = c.city_id
  left join lookups co  on co.id = c.country_id
  left join lookups src on src.id = c.source_id
  left join open_sum os on os.company_id = c.id
  left join open_cur oc on oc.company_id = c.id
  left join adv a on a.company_id = c.id
  left join people pe on pe.company_id = c.id
  left join ord od on od.company_id = c.id
  left join pay pa on pa.company_id = c.id
$$;
