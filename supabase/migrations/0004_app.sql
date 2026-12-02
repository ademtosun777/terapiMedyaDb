-- What the first app screens need: logins, the Reklamcı Paneli and "Aylık Borçlandır".

-- ───────────────────────── Logins ─────────────────────────
-- Name and e-mail shown in the app. Every new login gets a profile with the read-only role;
-- an admin then gives the right role (and, for a reklamcı, the team member it belongs to).
alter table profiles add column full_name text;
alter table profiles add column email text;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- ───────────────────────── Ad spends ─────────────────────────
-- The fee is always calculated by the database from the subscription's pricing.
create or replace function ad_spends_calc() returns trigger
language plpgsql as $$
declare s subscriptions%rowtype;
begin
  -- Recalculated only when the spend changes, so billed history keeps the fee it had.
  if tg_op = 'INSERT' or new.spend is distinct from old.spend
     or new.subscription_id is distinct from old.subscription_id then
    select * into s from subscriptions where id = new.subscription_id;
    new.calculated_fee := calc_ad_fee(s.ads_pricing, new.spend, s.ratio, s.min_fee, s.unit_price);
  end if;
  if tg_op = 'INSERT' and new.entered_by is null then
    new.entered_by := auth.uid();
  end if;
  if tg_op = 'UPDATE' and (new.spend, new.override_fee) is distinct from (old.spend, old.override_fee) then
    new.entered_by := coalesce(auth.uid(), new.entered_by);
    new.entered_at := now();
  end if;
  return new;
end $$;

create trigger ad_spends_calc before insert or update on ad_spends
  for each row execute function ad_spends_calc();

-- A billed (locked) spend cannot be changed by anyone but an admin.
create or replace function ad_spends_guard_locked() returns trigger
language plpgsql as $$
begin
  if old.locked and new.locked
     and (new.spend, new.override_fee, new.spend_currency) is distinct from (old.spend, old.override_fee, old.spend_currency)
     and current_app_role() is distinct from 'admin' then
    raise exception 'Bu dönem borçlandırıldı, harcama değiştirilemez';
  end if;
  return new;
end $$;

create trigger ad_spends_guard_locked before update on ad_spends
  for each row execute function ad_spends_guard_locked();

-- The read-only role sees ad spends too (admin/muhasebe and reklamcı have their own policies).
create policy ad_spends_user_read on ad_spends for select to authenticated
  using (current_app_role() = 'user');

-- ───────────────────────── Aylık Borçlandır ─────────────────────────
-- Subscriptions that run in a month.
create or replace function subscription_runs_in(s subscriptions, p_period date) returns boolean
language sql stable as $$
  select s.start_date < (p_period + interval '1 month')::date
     and (s.status = 'active' or (s.status = 'ended' and s.end_date >= p_period))
     and (s.end_date is null or s.end_date >= p_period)
$$;

-- TRY per unit for new orders: daily rate if loaded, otherwise the last rate used on an order.
create or replace function fx_rate_for(p_currency char(3), p_date date) returns numeric
language sql stable as $$
  select case when p_currency = 'TRY' then 1 else coalesce(
    (select rate_try from exchange_rates where currency = p_currency and rate_date <= p_date
     order by rate_date desc limit 1),
    (select fx_rate from orders where currency = p_currency and fx_rate <> 1
     order by order_date desc, id desc limit 1),
    1) end
$$;

-- Preview of a month. status:
--   ready          to be billed
--   missing_spend  ad service without a spend for the month
--   billed         already billed in the app
--   legacy_billed  an order for this customer + service + month came from the Sheets import
create or replace function billing_preview(p_period date)
returns table (
  subscription_id int, company_id int, company text, service_id int, service text,
  kind service_kind, currency char(3), invoice_type invoice_type, entity_id int,
  responsible text, spend numeric, spend_currency char(3), ad_spend_id int,
  calculated numeric, amount numeric, status text, note text, starts_this_month boolean
)
language sql stable security invoker as $$
  select s.id, c.id, c.name, v.id, v.name, v.kind, s.currency, s.invoice_type, s.entity_id,
         t.full_name,
         a.spend, a.spend_currency, a.id,
         case when v.kind = 'ads' then a.calculated_fee else s.unit_price end,
         case when v.kind = 'ads' then coalesce(a.override_fee, a.calculated_fee) else s.unit_price end,
         case
           when exists (select 1 from orders o where o.subscription_id = s.id and o.period = p_period) then 'billed'
           when exists (select 1 from orders o where o.subscription_id is null and o.company_id = s.company_id
                          and o.service_id = s.service_id
                          and coalesce(o.period, date_trunc('month', o.order_date)::date) = p_period) then 'legacy_billed'
           when v.kind = 'ads' and a.id is null then 'missing_spend'
           else 'ready'
         end,
         concat_ws(' · ',
           a.override_reason,
           case when a.spend_currency is distinct from s.currency and a.id is not null
                then 'harcama ' || a.spend_currency || ', fatura ' || s.currency end),
         date_trunc('month', s.start_date) = p_period
  from subscriptions s
  join companies c on c.id = s.company_id
  join services v on v.id = s.service_id
  left join team_members t on t.id = s.responsible_id
  left join ad_spends a on a.subscription_id = s.id and a.period = p_period
  where subscription_runs_in(s, p_period)
  order by v.kind desc, c.name, v.name, s.id
$$;

-- Bills the chosen lines of a month. p_lines = [{"subscription_id": 1, "amount": 1000}, ...]
-- A subscription already billed for the month is skipped, so pressing again is safe.
create or replace function run_billing(p_period date, p_lines jsonb, p_notes text default null)
returns int
language plpgsql security invoker as $$
declare
  v_run   int;
  v_count int := 0;
  l       record;
  s       subscriptions%rowtype;
  v_ad    ad_spends%rowtype;
  v_order int;
  v_end   date := (p_period + interval '1 month - 1 day')::date;
begin
  if current_app_role() not in ('admin', 'muhasebe') then
    raise exception 'Sadece admin ve muhasebe borçlandırabilir';
  end if;
  if extract(day from p_period) <> 1 then
    raise exception 'Dönem ayın ilk günü olmalı';
  end if;

  insert into billing_runs (period, run_by, notes) values (p_period, auth.uid(), p_notes)
  returning id into v_run;

  for l in select * from jsonb_to_recordset(p_lines) as x(subscription_id int, amount numeric) loop
    select * into s from subscriptions where id = l.subscription_id;
    if not found then raise exception 'Abonelik bulunamadı: %', l.subscription_id; end if;
    if l.amount is null or l.amount < 0 then raise exception 'Geçersiz tutar: %', l.subscription_id; end if;

    select * into v_ad from ad_spends where subscription_id = s.id and period = p_period;

    insert into orders (entity_id, company_id, service_id, subscription_id, billing_run_id, ad_spend_id,
                        period, order_date, due_date, completed_date, currency, fx_rate, cost,
                        quantity, unit_price, invoice_type, responsible_id, done)
    values (s.entity_id, s.company_id, s.service_id, s.id, v_run, v_ad.id,
            p_period, p_period, v_end, v_end, s.currency, fx_rate_for(s.currency, p_period), s.cost,
            1, l.amount, s.invoice_type, s.responsible_id, true)
    on conflict (subscription_id, period) where subscription_id is not null do nothing
    returning id into v_order;

    if v_order is not null then
      v_count := v_count + 1;
      if v_ad.id is not null then
        update ad_spends set locked = true where id = v_ad.id;
      end if;
    end if;
  end loop;

  update billing_runs set line_count = v_count where id = v_run;
  if v_count = 0 then
    delete from billing_runs where id = v_run;
  else
    -- Customers' advances go to the new orders right away.
    perform allocate_company_advances(c) from (
      select distinct company_id c from orders where billing_run_id = v_run) x;
  end if;
  return v_count;
end $$;
