-- Tax details of customers, our own company details for statements, customer delete rule,
-- and paged lists for Müşteriler and Siparişler.

-- ───────────────────────── Customer tax details ─────────────────────────
alter table companies add column if not exists legal_name text;    -- unvan on the invoice
alter table companies add column if not exists tax_number text;    -- VKN (10) or TCKN (11)
alter table companies add column if not exists tax_office text;    -- vergi dairesi
alter table companies add column if not exists address text;
alter table companies add column if not exists e_invoice boolean not null default false;  -- e-Fatura mükellefi
alter table companies add column if not exists e_archive boolean not null default false;  -- e-Arşiv

-- ───────────────────────── Our companies (for statements) ─────────────────────────
alter table entities add column if not exists legal_name text;
alter table entities add column if not exists tax_number text;
alter table entities add column if not exists tax_office text;
alter table entities add column if not exists address text;
alter table entities add column if not exists bank_name text;
alter table entities add column if not exists iban text;
alter table entities add column if not exists account_no text;

-- From the "Hesap Bilgileri" column of the customer tax sheet.
update entities set legal_name = 'TRP Medya Web Yazılım Bilgisayar Reklamcılık Ltd. Şti.',
                    bank_name = 'ING Bank', iban = 'TR28 0009 9029 4658 6700 1000 01',
                    account_no = '779-29465867-MT1'
where name = 'Terapi Medya' and legal_name is null;
update entities set legal_name = 'Terapi Media Global' where name = 'Terapi Media Global' and legal_name is null;

-- ───────────────────────── Deleting a customer ─────────────────────────
-- Admins only, and only a customer with no orders, payments or subscriptions (the foreign keys
-- refuse otherwise). Contacts links go with it; the people stay if they belong to other customers.
drop policy if exists companies_finance_write on companies;
drop policy if exists companies_finance_insert on companies;
drop policy if exists companies_finance_update on companies;
drop policy if exists companies_admin_delete on companies;
create policy companies_finance_insert on companies for insert to authenticated
  with check (current_app_role() in ('admin', 'muhasebe'));
create policy companies_finance_update on companies for update to authenticated
  using (current_app_role() in ('admin', 'muhasebe')) with check (current_app_role() in ('admin', 'muhasebe'));
create policy companies_admin_delete on companies for delete to authenticated
  using (current_app_role() = 'admin');

-- ───────────────────────── Müşteriler list ─────────────────────────
-- Adds the contact names (shown under the clinic) and whether the customer can be deleted.
drop function if exists companies_overview();
create function companies_overview()
returns table (
  id int, name text, legal_name text, sector text, city text, country text, active boolean,
  contacts text, active_subscriptions int, open_try numeric, overdue_try numeric, advance_try numeric,
  open_by_currency jsonb, last_order date, has_records boolean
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
  )
  select c.id, c.name, c.legal_name, s.name, ci.name, co.name, c.active, pe.names,
         (select count(*)::int from subscriptions x where x.company_id = c.id and x.status = 'active'),
         coalesce(os.open_try, 0), coalesce(os.overdue_try, 0), coalesce(a.advance_try, 0),
         coalesce(oc.by_cur, '{}'),
         (select max(order_date) from orders o where o.company_id = c.id),
         exists (select 1 from orders o where o.company_id = c.id)
           or exists (select 1 from payments p where p.company_id = c.id)
           or exists (select 1 from subscriptions x where x.company_id = c.id)
  from companies c
  left join lookups s  on s.id = c.sector_id
  left join lookups ci on ci.id = c.city_id
  left join lookups co on co.id = c.country_id
  left join open_sum os on os.company_id = c.id
  left join open_cur oc on oc.company_id = c.id
  left join adv a on a.company_id = c.id
  left join people pe on pe.company_id = c.id
$$;

-- ───────────────────────── Siparişler list ─────────────────────────
-- Any date range (or none = all), newest first, one page at a time, with the total row count.
drop function if exists orders_page(date, date, int, int, text, text, int, int);
create function orders_page(
  p_from date default null, p_to date default null, p_entity int default null, p_service int default null,
  p_status text default null, p_q text default null, p_limit int default 100, p_offset int default 0)
returns table (
  id int, legacy_id int, order_date date, due_date date, period date,
  company_id int, company text, service_id int, service text, project text, notes text,
  entity_id int, currency char(3), quantity numeric, unit_price numeric, subtotal numeric,
  invoice_type invoice_type, tax numeric, total numeric, cost numeric,
  responsible_id int, responsible text, paid numeric, remaining numeric,
  subscription_id int, from_billing boolean, total_count bigint
)
language sql stable security invoker as $$
  select o.id, o.legacy_id, o.order_date, o.due_date_effective, o.period,
         o.company_id, c.name, o.service_id, v.name, o.project, o.notes,
         o.entity_id, o.currency, o.quantity, o.unit_price, o.subtotal,
         o.invoice_type, o.tax, o.total, o.cost,
         o.responsible_id, t.full_name, b.paid, b.remaining,
         o.subscription_id, o.billing_run_id is not null,
         count(*) over ()
  from orders o
  join companies c on c.id = o.company_id
  join services v on v.id = o.service_id
  join order_balances b on b.order_id = o.id
  left join team_members t on t.id = o.responsible_id
  where (p_from is null or o.order_date >= p_from)
    and (p_to is null or o.order_date <= p_to)
    and (p_entity is null or o.entity_id = p_entity)
    and (p_service is null or o.service_id = p_service)
    and (p_status is null
         or (p_status = 'open' and b.remaining > 0.05)
         or (p_status = 'paid' and b.remaining <= 0.05)
         or (p_status = 'overdue' and b.remaining > 0.05 and o.due_date_effective < current_date))
    and (p_q is null or c.name ilike '%' || p_q || '%' or o.project ilike '%' || p_q || '%'
         or o.notes ilike '%' || p_q || '%')
  order by o.order_date desc, o.id desc
  limit p_limit offset p_offset
$$;

-- Totals for the same filter (all pages), per currency.
create or replace function orders_totals(
  p_from date default null, p_to date default null, p_entity int default null, p_service int default null,
  p_status text default null, p_q text default null)
returns table (currency char(3), subtotal numeric, total numeric, remaining numeric, n bigint)
language sql stable security invoker as $$
  select o.currency, sum(o.subtotal), sum(o.total), sum(greatest(b.remaining, 0)) filter (where b.remaining > 0.05), count(*)
  from orders o
  join companies c on c.id = o.company_id
  join order_balances b on b.order_id = o.id
  where (p_from is null or o.order_date >= p_from)
    and (p_to is null or o.order_date <= p_to)
    and (p_entity is null or o.entity_id = p_entity)
    and (p_service is null or o.service_id = p_service)
    and (p_status is null
         or (p_status = 'open' and b.remaining > 0.05)
         or (p_status = 'paid' and b.remaining <= 0.05)
         or (p_status = 'overdue' and b.remaining > 0.05 and o.due_date_effective < current_date))
    and (p_q is null or c.name ilike '%' || p_q || '%' or o.project ilike '%' || p_q || '%'
         or o.notes ilike '%' || p_q || '%')
  group by o.currency order by o.currency
$$;
