alter table public.collection_plans
  add column normal_target numeric(14,2) check (normal_target >= 0);

alter table public.payments
  drop constraint payments_collection_plan_part_check,
  add constraint payments_collection_plan_part_check
    check (collection_plan_part in ('ads', 'remainder', 'cash'));

create or replace view public.collection_plan_overview with (security_invoker = true) as
select p.id, p.company_id, p.entity_id, p.period, p.remainder_method,
       least(p.ad_target, o.total) as ad_amount,
       least(coalesce(p.normal_target, o.total), greatest(o.total - p.ad_target, 0)) as remainder_amount,
       o.remaining,
       coalesce(pay.ad_paid, 0) as ad_paid,
       coalesce(pay.remainder_paid, 0) as remainder_paid,
       greatest(o.total - p.ad_target - coalesce(p.normal_target, o.total), 0) as cash_amount,
       coalesce(pay.cash_paid, 0) as cash_paid, p.normal_target, p.ad_target
from public.collection_plans p
cross join lateral (
  select coalesce(sum(b.total), 0) as total,
         coalesce(sum(greatest(b.remaining, 0)), 0) as remaining
  from public.orders o join public.order_balances b on b.order_id = o.id
  where o.company_id = p.company_id and o.entity_id = p.entity_id
    and ((p.normal_target is null and o.period = p.period and o.billing_run_id is not null)
      or (p.normal_target is not null and coalesce(o.period, date_trunc('month', o.order_date)::date) = p.period)) and o.currency = 'TRY'
) o
cross join lateral (
  select sum(amount) filter (where collection_plan_part = 'ads') as ad_paid,
         sum(amount) filter (where collection_plan_part = 'remainder') as remainder_paid,
         sum(amount) filter (where collection_plan_part = 'cash') as cash_paid
  from public.payments where collection_plan_id = p.id
) pay;

create or replace function public.record_collection_plan_payment(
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
  if p_part is null or p_part not in ('ads', 'remainder', 'cash') or p_amount is null or p_amount <= 0
    or p_amount <> round(p_amount, 2) or p_date is null or p_request is null
    or not exists (select 1 from accounts where id = p_account and active) then
    raise exception 'Invalid collection details';
  end if;

  select * into strict v_plan from collection_plans where id = p_plan;
  if (p_part = 'cash' or (p_part = 'remainder' and v_plan.remainder_method = 'cash'))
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
    when p_part = 'cash' then v_balance.cash_amount - v_balance.cash_paid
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
      and ((v_plan.normal_target is null and o.period = v_plan.period and o.billing_run_id is not null)
        or (v_plan.normal_target is not null and coalesce(o.period, date_trunc('month', o.order_date)::date) = v_plan.period)) and o.currency = 'TRY' and b.remaining > 0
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


create function public.collection_plan_periods(p_company integer)
returns table(period date, entity_id integer, entity text, total numeric, remaining numeric)
language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(o.period, date_trunc('month', o.order_date)::date),
    o.entity_id, e.name, sum(o.total), sum(greatest(b.remaining, 0))
  from orders o join order_balances b on b.order_id = o.id
  join entities e on e.id = o.entity_id
  where o.company_id = p_company and o.currency = 'TRY'
    and (select current_app_role()) in ('admin', 'muhasebe')
  group by 1, 2, 3
  having sum(o.total) > 0
  order by 1 desc, 2
$$;

create function public.save_direct_collection_plan(
  p_company integer, p_entity integer, p_period date, p_ads numeric, p_normal numeric, p_total numeric
) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id integer;
  v_total numeric;
  v_ads_paid numeric;
  v_normal_paid numeric;
  v_cash_paid numeric;
  v_method text;
begin
  if coalesce(current_app_role() not in ('admin', 'muhasebe'), true) then
    raise exception 'Finance role required';
  end if;
  if p_ads is null or p_normal is null or p_ads < 0 or p_normal < 0
    or p_ads <> round(p_ads, 2) or p_normal <> round(p_normal, 2) then
    raise exception 'Invalid plan amounts';
  end if;

  perform id from orders where company_id = p_company and currency = 'TRY' order by id for update;
  select total into v_total from collection_plan_periods(p_company)
    where entity_id = p_entity and period = p_period;
  if coalesce(v_total, 0) <= 0 or v_total is distinct from p_total then
    raise exception 'Period total changed';
  end if;
  if p_ads + p_normal > v_total then raise exception 'Plan exceeds period total'; end if;

  select p.id, p.remainder_method into v_id, v_method from collection_plans p
    where company_id = p_company and entity_id = p_entity and period = p_period;
  if found then
    select coalesce(sum(amount) filter (where collection_plan_part = 'ads'), 0),
      coalesce(sum(amount) filter (where collection_plan_part = 'remainder'), 0),
      coalesce(sum(amount) filter (where collection_plan_part = 'cash'), 0)
    into v_ads_paid, v_normal_paid, v_cash_paid
    from payments where collection_plan_id = v_id;
    if v_method <> 'invoiced' and v_normal_paid > 0 then
      raise exception 'Existing collections use the previous plan';
    end if;
    if p_ads < v_ads_paid or p_normal < v_normal_paid or v_total - p_ads - p_normal < v_cash_paid then
      raise exception 'Plan amount is below an existing collection';
    end if;
    update collection_plans set ad_target = p_ads, normal_target = p_normal, remainder_method = 'invoiced'
      where id = v_id;
  else
    insert into collection_plans(company_id, entity_id, period, ad_target, normal_target, remainder_method)
    values (p_company, p_entity, p_period, p_ads, p_normal, 'invoiced') returning id into v_id;
  end if;
  return v_id;
end $$;

revoke execute on function public.collection_plan_periods(integer) from public;
revoke execute on function public.save_direct_collection_plan(integer,integer,date,numeric,numeric,numeric) from public;
grant execute on function public.collection_plan_periods(integer) to authenticated;
grant execute on function public.save_direct_collection_plan(integer,integer,date,numeric,numeric,numeric) to authenticated;
