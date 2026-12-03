alter table public.collection_plans add column descriptions jsonb not null default '{}'::jsonb;

create or replace view public.collection_plan_overview with (security_invoker = true) as
select p.id, p.company_id, p.entity_id, p.period, p.remainder_method,
       least(p.ad_target, o.total) as ad_amount,
       least(coalesce(p.normal_target, o.total), greatest(o.total - p.ad_target, 0)) as remainder_amount,
       o.remaining,
       coalesce(pay.ad_paid, 0) as ad_paid,
       coalesce(pay.remainder_paid, 0) as remainder_paid,
       greatest(o.total - p.ad_target - coalesce(p.normal_target, o.total), 0) as cash_amount,
       coalesce(pay.cash_paid, 0) as cash_paid, p.normal_target, p.ad_target, p.descriptions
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

create function public.save_direct_collection_plan(
  p_company integer, p_entity integer, p_period date, p_ads numeric, p_normal numeric, p_total numeric, p_descriptions jsonb
) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id integer;
  v_total numeric;
  v_ads_paid numeric;
  v_normal_paid numeric;
  v_cash_paid numeric;
  v_method text;
  v_descriptions jsonb := jsonb_build_object(
    'ads', nullif(btrim(p_descriptions->>'ads'), ''),
    'remainder', nullif(btrim(p_descriptions->>'remainder'), ''),
    'cash', nullif(btrim(p_descriptions->>'cash'), '')
  );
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
    update collection_plans set ad_target = p_ads, normal_target = p_normal, remainder_method = 'invoiced', descriptions = v_descriptions
      where id = v_id;
  else
    insert into collection_plans(company_id, entity_id, period, ad_target, normal_target, remainder_method, descriptions)
    values (p_company, p_entity, p_period, p_ads, p_normal, 'invoiced', v_descriptions) returning id into v_id;
  end if;
  return v_id;
end $$;

drop function public.save_direct_collection_plan(integer,integer,date,numeric,numeric,numeric);

create function public.delete_collection_plan(p_plan integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company integer;
begin
  if coalesce(current_app_role() not in ('admin', 'muhasebe'), true) then
    raise exception 'Finance role required';
  end if;
  select company_id into v_company from collection_plans where id = p_plan;
  if not found then return; end if;
  perform id from orders where company_id = v_company and currency = 'TRY' order by id for update;
  if exists (select 1 from payments where collection_plan_id = p_plan) then
    raise exception 'Plan has linked collections';
  end if;
  delete from collection_plans where id = p_plan;
end $$;

revoke execute on function public.save_direct_collection_plan(integer,integer,date,numeric,numeric,numeric,jsonb) from public;
revoke execute on function public.delete_collection_plan(integer) from public;
grant execute on function public.save_direct_collection_plan(integer,integer,date,numeric,numeric,numeric,jsonb) to authenticated;
grant execute on function public.delete_collection_plan(integer) to authenticated;
