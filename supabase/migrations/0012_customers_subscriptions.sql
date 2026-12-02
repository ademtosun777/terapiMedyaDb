-- Rules for adding and editing customers and subscriptions in the app.

-- ───────────────────────── Customers ─────────────────────────
-- One company per name (spaces and letter case do not make a new company).
create or replace function companies_clean() returns trigger
language plpgsql as $$
begin
  new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  if new.name = '' then raise exception 'Müşteri adı boş olamaz'; end if;
  new.website := nullif(btrim(new.website), '');
  new.notes := nullif(btrim(new.notes), '');
  return new;
end $$;

drop trigger if exists companies_clean on companies;
create trigger companies_clean before insert or update on companies
  for each row execute function companies_clean();

create unique index if not exists companies_name_uq on companies (lower(name));

create or replace function contacts_clean() returns trigger
language plpgsql as $$
begin
  new.full_name := regexp_replace(btrim(new.full_name), '\s+', ' ', 'g');
  if new.full_name = '' then raise exception 'Kişi adı boş olamaz'; end if;
  new.phone := nullif(btrim(new.phone), '');
  new.email := nullif(lower(btrim(new.email)), '');
  return new;
end $$;

drop trigger if exists contacts_clean on contacts;
create trigger contacts_clean before insert or update on contacts
  for each row execute function contacts_clean();

-- Only one main contact per company. Merged customers came with two; the first added stays main.
update company_contacts cc set is_primary = false
where is_primary and exists (select 1 from company_contacts o
  where o.company_id = cc.company_id and o.is_primary and o.contact_id < cc.contact_id);
create unique index if not exists company_contacts_one_primary on company_contacts (company_id) where is_primary;

-- ───────────────────────── Subscriptions ─────────────────────────
create or replace function subscriptions_check() returns trigger
language plpgsql as $$
declare v_kind service_kind;
begin
  select kind into v_kind from services where id = new.service_id;
  if tg_op = 'UPDATE' and (new.company_id <> old.company_id or new.service_id <> old.service_id)
     and exists (select 1 from orders where subscription_id = new.id) then
    raise exception 'Borçlandırılmış bir aboneliğin müşterisi veya hizmeti değiştirilemez; aboneliği bitirip yenisini açın';
  end if;
  -- Pricing is checked for new subscriptions and when pricing changes, so old history rows can still be edited.
  if tg_op = 'UPDATE' and (new.service_id, new.ads_pricing, new.ratio, new.min_fee, new.unit_price)
       is not distinct from (old.service_id, old.ads_pricing, old.ratio, old.min_fee, old.unit_price) then
    null;
  elsif v_kind = 'ads' then
    if new.ads_pricing is null then raise exception 'Reklam aboneliğinde fiyatlama seçilmeli (komisyon ya da sabit ücret)'; end if;
    if new.ads_pricing = 'commission' and (new.ratio is null or new.ratio < 0 or new.ratio >= 1) then
      raise exception 'Komisyon oranı %% 0 ile %% 100 arasında olmalı (%% 0 = ücretsiz)';
    end if;
    if new.ads_pricing = 'fixed_fee' and coalesce(new.unit_price, 0) <= 0 then
      raise exception 'Sabit ücretli reklam aboneliğinde ücret girilmeli';
    end if;
  else
    new.ads_pricing := null; new.ratio := null; new.min_fee := null;
    if new.unit_price is null or new.unit_price < 0 then raise exception 'Aylık ücret girilmeli'; end if;
  end if;
  if new.end_date is not null and new.end_date < new.start_date then
    raise exception 'Bitiş tarihi başlangıçtan önce olamaz';
  end if;
  if new.status = 'ended' and new.end_date is null then
    raise exception 'Biten abonelikte bitiş tarihi olmalı';
  end if;
  return new;
end $$;

drop trigger if exists subscriptions_check on subscriptions;
-- Named to run after subscriptions_ads_invoice (alphabetical), which may change invoice_type.
create trigger subscriptions_check before insert or update on subscriptions
  for each row execute function subscriptions_check();

-- New pricing applies to spends of this subscription that are not billed yet.
create or replace function subscriptions_reprice() returns trigger
language plpgsql as $$
begin
  if (new.ads_pricing, new.ratio, new.min_fee, new.unit_price) is distinct from
     (old.ads_pricing, old.ratio, old.min_fee, old.unit_price) then
    update ad_spends
       set calculated_fee = calc_ad_fee(new.ads_pricing, spend, new.ratio, new.min_fee, new.unit_price)
     where subscription_id = new.id and not locked;
  end if;
  return null;
end $$;

drop trigger if exists subscriptions_reprice on subscriptions;
create trigger subscriptions_reprice after update on subscriptions
  for each row execute function subscriptions_reprice();

-- The customer card now also lists ended subscriptions (greyed), and the full contact rows.
create or replace function company_statement(p_company int)
returns jsonb
language sql stable security invoker as $$
  select jsonb_build_object(
    'company', (select to_jsonb(x) from (
        select c.id, c.name, c.website, c.notes, c.since, c.legacy_cid, c.active,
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

-- Müşteriler list: inactive customers are marked.
drop function if exists companies_overview();
create function companies_overview()
returns table (
  id int, name text, sector text, city text, country text, active boolean,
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
  select c.id, c.name, s.name, ci.name, co.name, c.active,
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
