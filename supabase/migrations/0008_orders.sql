-- Orders entered and edited in the app (Siparişler screen and the customer card).

-- Who entered an order.
alter table orders add column if not exists created_by uuid references profiles(id) default auth.uid();

-- TRY rate of the day for orders in foreign currency.
create or replace function orders_defaults() returns trigger
language plpgsql as $$
begin
  if new.currency <> 'TRY' and coalesce(new.fx_rate, 1) = 1 then
    new.fx_rate := fx_rate_for(new.currency, new.order_date);
  end if;
  return new;
end $$;

drop trigger if exists orders_defaults on orders;
create trigger orders_defaults before insert or update of currency, order_date on orders
  for each row execute function orders_defaults();

-- An order cannot be lowered below what has already been paid on it.
create or replace function orders_guard_paid() returns trigger
language plpgsql as $$
declare v_paid numeric;
begin
  select new.legacy_paid + coalesce(sum(amount), 0) into v_paid
  from payment_allocations where order_id = new.id;
  if new.total < v_paid - 0.005 then
    raise exception 'Siparişin toplamı ödenen tutardan (%) az olamaz', v_paid;
  end if;
  if tg_op = 'UPDATE' and (new.company_id <> old.company_id or new.currency <> old.currency)
     and exists (select 1 from payment_allocations where order_id = new.id) then
    raise exception 'Tahsilat dağıtılmış bir siparişin müşterisi veya para birimi değiştirilemez';
  end if;
  return new;
end $$;

drop trigger if exists orders_guard_paid on orders;
create constraint trigger orders_guard_paid after update on orders
  deferrable initially immediate
  for each row execute function orders_guard_paid();

-- A new order picks up the customer's advance right away.
create or replace function orders_after_insert() returns trigger
language plpgsql as $$
begin
  perform allocate_company_advances(new.company_id);
  return null;
end $$;

drop trigger if exists orders_apply_advance on orders;
create trigger orders_apply_advance after insert on orders
  for each row execute function orders_after_insert();

-- Deleting an order is for admins only (its payments go back to being an advance).
drop policy if exists orders_finance_write on orders;
create policy orders_finance_insert on orders for insert to authenticated
  with check (current_app_role() in ('admin', 'muhasebe'));
create policy orders_finance_update on orders for update to authenticated
  using (current_app_role() in ('admin', 'muhasebe'))
  with check (current_app_role() in ('admin', 'muhasebe'));
create policy orders_admin_delete on orders for delete to authenticated
  using (current_app_role() = 'admin');

-- Siparişler list: one month (by order date), optional company / service / status / text filters.
create or replace function orders_search(
  p_month date, p_entity int default null, p_service int default null,
  p_status text default null, p_q text default null)
returns table (
  id int, legacy_id int, order_date date, due_date date, period date,
  company_id int, company text, service_id int, service text, project text, notes text,
  entity_id int, currency char(3), quantity numeric, unit_price numeric, subtotal numeric,
  invoice_type invoice_type, tax numeric, total numeric, cost numeric,
  responsible_id int, responsible text, paid numeric, remaining numeric,
  subscription_id int, from_billing boolean
)
language sql stable security invoker as $$
  select o.id, o.legacy_id, o.order_date, o.due_date_effective, o.period,
         o.company_id, c.name, o.service_id, v.name, o.project, o.notes,
         o.entity_id, o.currency, o.quantity, o.unit_price, o.subtotal,
         o.invoice_type, o.tax, o.total, o.cost,
         o.responsible_id, t.full_name, b.paid, b.remaining,
         o.subscription_id, o.billing_run_id is not null
  from orders o
  join companies c on c.id = o.company_id
  join services v on v.id = o.service_id
  join order_balances b on b.order_id = o.id
  left join team_members t on t.id = o.responsible_id
  where o.order_date >= p_month and o.order_date < (p_month + interval '1 month')::date
    and (p_entity is null or o.entity_id = p_entity)
    and (p_service is null or o.service_id = p_service)
    and (p_status is null
         or (p_status = 'open' and b.remaining > 0.05)
         or (p_status = 'paid' and b.remaining <= 0.05)
         or (p_status = 'overdue' and b.remaining > 0.05 and o.due_date_effective < current_date))
    and (p_q is null or c.name ilike '%' || p_q || '%' or o.project ilike '%' || p_q || '%'
         or o.notes ilike '%' || p_q || '%')
  order by o.order_date desc, c.name, o.id desc
$$;
