-- Orders: default due date, billing due on the 20th, and planned orders.
--  * an order saved without a due date gets order_date + 15 days (editable). Every existing
--    order already has a due date (from the sheet or from billing), so nothing to backfill;
--  * monthly billing: due on the 20th of the billed month (1 Dec → 20 Dec);
--  * planned orders: expected work with an estimate, not counted in debt or revenue, usable in
--    forecasts and convertible into a real order. Replaces the old copy-of-orders table
--    (its 2 rows are carried over).

-- ───────────── Default due date ─────────────
create or replace function orders_default_due() returns trigger
language plpgsql as $$
begin
  if new.due_date is null then
    new.due_date := new.order_date + 15;
  end if;
  return new;
end $$;
drop trigger if exists orders_default_due on orders;
create trigger orders_default_due before insert or update of due_date, order_date on orders
  for each row execute function orders_default_due();

-- ───────────── Billing: due on the 20th ─────────────
create or replace function run_billing(p_period date, p_lines jsonb, p_notes text default null)
returns integer
language plpgsql as $$
declare
  v_run   int;
  v_count int := 0;
  l       record;
  s       subscriptions%rowtype;
  v_ad    ad_spends%rowtype;
  v_order int;
  v_end   date := (p_period + interval '1 month - 1 day')::date;
  v_due   date := p_period + 19;          -- the 20th of the billed month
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
            p_period, p_period, v_due, v_end, s.currency, fx_rate_for(s.currency, p_period), s.cost,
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
    perform allocate_company_advances(c) from (
      select distinct company_id c from orders where billing_run_id = v_run) x;
  end if;
  return v_count;
end $$;

-- ───────────── Planned orders ─────────────
create type planned_status as enum ('planned', 'converted', 'cancelled');

alter table planned_orders rename to planned_orders_old;

create table planned_orders (
  id             serial primary key,
  company_id     int not null references companies(id),
  service_id     int not null references services(id),
  entity_id      int not null references entities(id) default 1,
  planned_date   date not null,
  currency       char(3) not null references currencies(code) default 'TRY',
  amount         numeric(14,2) not null check (amount >= 0),   -- estimate, before VAT
  est_cost       numeric(14,2) not null default 0 check (est_cost >= 0),
  invoice_type   invoice_type not null default 'faturasiz',
  description    text,
  status         planned_status not null default 'planned',
  order_id       int references orders(id) on delete set null,  -- the real order once converted
  responsible_id int references team_members(id),
  created_by     uuid references profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);

insert into planned_orders (company_id, service_id, entity_id, planned_date, currency, amount, est_cost,
                            invoice_type, description, responsible_id, created_at)
select company_id, service_id, entity_id, order_date, currency, coalesce(subtotal, quantity * unit_price), coalesce(cost, 0),
       invoice_type, notes, responsible_id, created_at
from planned_orders_old;
drop table planned_orders_old;

alter table planned_orders enable row level security;
create policy planned_orders_read on planned_orders for select to authenticated using ((select current_app_role()) is not null);
create policy planned_orders_insert on planned_orders for insert to authenticated with check ((select current_app_role()) in ('admin','muhasebe'));
create policy planned_orders_update on planned_orders for update to authenticated
  using ((select current_app_role()) in ('admin','muhasebe')) with check ((select current_app_role()) in ('admin','muhasebe'));
create policy planned_orders_delete on planned_orders for delete to authenticated using ((select current_app_role()) = 'admin');

-- Turns a planned order into a real order (due date: the default rule). Returns the order id.
create or replace function convert_planned_order(p_id int, p_order_date date default null)
returns int
language plpgsql security invoker as $$
declare p planned_orders%rowtype; v_order int; v_date date;
begin
  select * into p from planned_orders where id = p_id for update;
  if not found then raise exception 'Planlanan sipariş bulunamadı'; end if;
  if p.status <> 'planned' then raise exception 'Bu plan zaten siparişe çevrilmiş ya da iptal edilmiş'; end if;
  v_date := coalesce(p_order_date, p.planned_date);
  insert into orders (entity_id, company_id, service_id, order_date, currency, fx_rate, cost,
                      quantity, unit_price, invoice_type, responsible_id, notes)
  values (p.entity_id, p.company_id, p.service_id, v_date, p.currency, fx_rate_for(p.currency, v_date), p.est_cost,
          1, p.amount, p.invoice_type, p.responsible_id, p.description)
  returning id into v_order;
  update planned_orders set status = 'converted', order_id = v_order where id = p_id;
  perform allocate_company_advances(p.company_id);
  return v_order;
end $$;
