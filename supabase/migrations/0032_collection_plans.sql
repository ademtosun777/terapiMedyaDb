create table public.collection_plan_templates (
  company_id integer primary key references public.companies(id) on delete cascade,
  ad_target numeric(14,2) not null check (ad_target > 0),
  remainder_method text not null check (remainder_method in ('invoiced', 'cash'))
);

create table public.collection_plans (
  id serial primary key,
  company_id integer not null references public.companies(id),
  entity_id integer not null references public.entities(id),
  period date not null,
  ad_target numeric(14,2) not null,
  remainder_method text not null,
  unique (company_id, entity_id, period)
);

alter table public.payments
  add column collection_plan_id integer references public.collection_plans(id),
  add column collection_plan_part text check (collection_plan_part in ('ads', 'remainder')),
  add column collection_request_id uuid unique,
  add constraint payments_collection_plan_pair check ((collection_plan_id is null) = (collection_plan_part is null));
create index payments_collection_plan_idx on public.payments(collection_plan_id) where collection_plan_id is not null;

alter table public.collection_plan_templates enable row level security;
alter table public.collection_plans enable row level security;

create policy collection_plan_templates_finance on public.collection_plan_templates for all to authenticated
  using ((select current_app_role()) in ('admin', 'muhasebe'))
  with check ((select current_app_role()) in ('admin', 'muhasebe'));
create policy collection_plans_finance_read on public.collection_plans for select to authenticated
  using ((select current_app_role()) in ('admin', 'muhasebe'));

create function public.run_billing_with_collection_plans(p_period date, p_lines jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_count integer;
begin
  if coalesce(current_app_role() not in ('admin', 'muhasebe'), true) then
    raise exception 'Finance role required';
  end if;

  v_count := run_billing(p_period, p_lines);
  insert into collection_plans (company_id, entity_id, period, ad_target, remainder_method)
  select distinct o.company_id, o.entity_id, p_period, t.ad_target, t.remainder_method
  from jsonb_to_recordset(p_lines) as line(subscription_id integer)
  join orders o on o.subscription_id = line.subscription_id and o.period = p_period
  join collection_plan_templates t on t.company_id = o.company_id
  where o.billing_run_id is not null and o.currency = 'TRY'
  on conflict (company_id, entity_id, period) do nothing;
  return v_count;
end $$;

create view public.collection_plan_overview with (security_invoker = true) as
select p.id, p.company_id, p.entity_id, p.period, p.remainder_method,
       least(p.ad_target, o.total) as ad_amount,
       greatest(o.total - p.ad_target, 0) as remainder_amount,
       o.remaining,
       coalesce(pay.ad_paid, 0) as ad_paid,
       coalesce(pay.remainder_paid, 0) as remainder_paid
from public.collection_plans p
cross join lateral (
  select coalesce(sum(b.total), 0) as total,
         coalesce(sum(greatest(b.remaining, 0)), 0) as remaining
  from public.orders o join public.order_balances b on b.order_id = o.id
  where o.company_id = p.company_id and o.entity_id = p.entity_id
    and o.period = p.period and o.billing_run_id is not null and o.currency = 'TRY'
) o
cross join lateral (
  select sum(amount) filter (where collection_plan_part = 'ads') as ad_paid,
         sum(amount) filter (where collection_plan_part = 'remainder') as remainder_paid
  from public.payments where collection_plan_id = p.id
) pay;

create function public.record_collection_plan_payment(
  p_plan integer, p_part text, p_account integer, p_date date, p_amount numeric, p_notes text, p_request uuid
) returns integer language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_plan collection_plans%rowtype;
  v_balance record;
  v_order record;
  v_payment integer;
  v_left numeric := p_amount;
  v_part_remaining numeric;
  v_applied numeric;
begin
  if coalesce(current_app_role() not in ('admin', 'muhasebe'), true) then
    raise exception 'Finance role required';
  end if;
  if p_part is null or p_part not in ('ads', 'remainder') or p_amount is null or p_amount <= 0
    or p_amount <> round(p_amount, 2) or p_date is null or p_request is null
    or not exists (select 1 from accounts where id = p_account and active) then
    raise exception 'Invalid collection details';
  end if;

  select * into strict v_plan from collection_plans where id = p_plan;
  if p_part = 'remainder' and v_plan.remainder_method = 'cash'
    and not exists (select 1 from accounts where id = p_account and kind = 'cash') then
    raise exception 'A cash account is required for cash collections';
  end if;
  perform id from orders
    where company_id = v_plan.company_id and currency = 'TRY'
    order by id for update;

  select id into v_payment from payments where collection_request_id = p_request
    and collection_plan_id = p_plan and collection_plan_part = p_part
    and account_id = p_account and payment_date = p_date and amount = p_amount;
  if found then return v_payment; end if;

  select * into strict v_balance from collection_plan_overview where id = p_plan;
  v_part_remaining := case when p_part = 'ads' then v_balance.ad_amount - v_balance.ad_paid
    else v_balance.remainder_amount - v_balance.remainder_paid end;
  if p_amount > least(v_balance.remaining, v_part_remaining) then
    raise exception 'Amount exceeds the outstanding plan or order balance';
  end if;

  insert into payments (company_id, account_id, payment_date, currency, amount, notes, auto_allocate, collection_plan_id, collection_plan_part, collection_request_id)
  values (v_plan.company_id, p_account, p_date, 'TRY', p_amount, nullif(btrim(p_notes), ''), false, p_plan, p_part, p_request)
  returning id into v_payment;

  for v_order in
    select o.id, b.remaining from orders o join order_balances b on b.order_id = o.id
    where o.company_id = v_plan.company_id and o.entity_id = v_plan.entity_id
      and o.period = v_plan.period and o.billing_run_id is not null and o.currency = 'TRY' and b.remaining > 0
    order by o.due_date_effective, o.id
  loop
    v_applied := least(v_left, v_order.remaining);
    insert into payment_allocations (payment_id, order_id, amount, is_manual)
    values (v_payment, v_order.id, v_applied, true);
    v_left := v_left - v_applied;
    exit when v_left = 0;
  end loop;
  if v_left <> 0 then raise exception 'Order balances changed'; end if;
  return v_payment;
end $$;

revoke execute on function public.run_billing_with_collection_plans(date,jsonb) from public;
revoke execute on function public.record_collection_plan_payment(integer,text,integer,date,numeric,text,uuid) from public;
grant execute on function public.run_billing_with_collection_plans(date,jsonb) to authenticated;
grant execute on function public.record_collection_plan_payment(integer,text,integer,date,numeric,text,uuid) to authenticated;

create function public.preview_collection_plans(p_period date, p_lines jsonb)
returns table(company_id integer, company text, entity_id integer, entity text, total numeric,
  ad_amount numeric, remainder_amount numeric, remainder_method text)
language sql stable security invoker set search_path = public, pg_temp as $$
  with chosen as (
    select distinct s.company_id, s.entity_id
    from jsonb_to_recordset(p_lines) as line(subscription_id integer, amount numeric)
    join subscriptions s on s.id = line.subscription_id and s.currency = 'TRY'
    join collection_plan_templates t on t.company_id = s.company_id
  ),
  values_by_order as (
    select o.company_id, o.entity_id, o.total
    from chosen x join orders o using (company_id, entity_id)
    where o.period = p_period and o.billing_run_id is not null and o.currency = 'TRY'
    union all
    select s.company_id, s.entity_id,
      round(round(line.amount, 2) * (1 + invoice_tax_rate(s.invoice_type) / 100), 2)
    from jsonb_to_recordset(p_lines) as line(subscription_id integer, amount numeric)
    join subscriptions s on s.id = line.subscription_id and s.currency = 'TRY'
    join chosen x using (company_id, entity_id)
    where not exists (select 1 from orders o where o.subscription_id = s.id and o.period = p_period)
  )
  select x.company_id, c.name, x.entity_id, e.name, sum(x.total),
    least(coalesce(p.ad_target, t.ad_target), sum(x.total)),
    greatest(sum(x.total) - coalesce(p.ad_target, t.ad_target), 0),
    coalesce(p.remainder_method, t.remainder_method)
  from values_by_order x
  join companies c on c.id = x.company_id
  join entities e on e.id = x.entity_id
  join collection_plan_templates t on t.company_id = x.company_id
  left join collection_plans p on p.company_id = x.company_id and p.entity_id = x.entity_id and p.period = p_period
  group by x.company_id, c.name, x.entity_id, e.name, p.ad_target, t.ad_target, p.remainder_method, t.remainder_method
  order by c.name, e.name
$$;
revoke execute on function public.preview_collection_plans(date,jsonb) from public;
grant execute on function public.preview_collection_plans(date,jsonb) to authenticated;
