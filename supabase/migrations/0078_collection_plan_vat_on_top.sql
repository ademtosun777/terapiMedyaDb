-- Tahsilat planı: siparişler faturasızken müşteri fatura isterse KDV'yi müşteri öder.
-- Bu planlarda ad_target ve normal_target KDV hariç matrahtır; elden tutardan yalnızca matrah düşülür
-- (elden = dönem toplamı - matrahlar) ve KDV cariye işlenmez.
-- Siparişlerin toplamında KDV zaten varsa (vat_on_top = false) tutarlar eskisi gibi KDV dahildir.
alter table public.collection_plans add column vat_on_top boolean not null default false;

update public.collection_plans p set vat_on_top = true
where p.normal_target is not null and not exists (
  select 1 from public.orders o
  where o.company_id = p.company_id and o.entity_id = p.entity_id and o.currency = 'TRY'
    and coalesce(o.period, date_trunc('month', o.order_date)::date) = p.period and coalesce(o.tax, 0) <> 0);

create or replace view public.collection_plan_overview with (security_invoker = true) as
 SELECT p.id,
    p.company_id,
    p.entity_id,
    p.period,
    p.remainder_method,
    LEAST(p.ad_target, o.total) AS ad_amount,
    LEAST(COALESCE(p.normal_target, o.total), GREATEST((o.total - p.ad_target), (0)::numeric)) AS remainder_amount,
    o.remaining,
    COALESCE(pay.ad_paid, (0)::numeric) AS ad_paid,
    COALESCE(pay.remainder_paid, (0)::numeric) AS remainder_paid,
    GREATEST(((o.total - p.ad_target) - COALESCE(p.normal_target, o.total)), (0)::numeric) AS cash_amount,
    COALESCE(pay.cash_paid, (0)::numeric) AS cash_paid,
    p.normal_target,
    p.ad_target,
    p.descriptions,
    p.vat_on_top
   FROM ((collection_plans p
     CROSS JOIN LATERAL ( SELECT COALESCE(sum(b.total), (0)::numeric) AS total,
            COALESCE(sum(GREATEST(b.remaining, (0)::numeric)), (0)::numeric) AS remaining
           FROM (orders o_1
             JOIN order_balances b ON ((b.order_id = o_1.id)))
          WHERE ((o_1.company_id = p.company_id) AND (o_1.entity_id = p.entity_id) AND (((p.normal_target IS NULL) AND (o_1.period = p.period) AND (o_1.billing_run_id IS NOT NULL)) OR ((p.normal_target IS NOT NULL) AND (COALESCE(o_1.period, (date_trunc('month'::text, (o_1.order_date)::timestamp with time zone))::date) = p.period))) AND (o_1.currency = 'TRY'::bpchar))) o)
     CROSS JOIN LATERAL ( SELECT sum(payments.amount) FILTER (WHERE (payments.collection_plan_part = 'ads'::text)) AS ad_paid,
            sum(payments.amount) FILTER (WHERE (payments.collection_plan_part = 'remainder'::text)) AS remainder_paid,
            sum(payments.amount) FILTER (WHERE (payments.collection_plan_part = 'cash'::text)) AS cash_paid
           FROM payments
          WHERE (payments.collection_plan_id = p.id)) pay);

drop function public.collection_plan_periods(integer);
CREATE OR REPLACE FUNCTION public.collection_plan_periods(p_company integer)
 RETURNS TABLE(period date, entity_id integer, entity text, total numeric, remaining numeric, tax numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(o.period, date_trunc('month', o.order_date)::date),
    o.entity_id, e.name, sum(o.total), sum(greatest(b.remaining, 0)), sum(coalesce(o.tax, 0))
  from orders o join order_balances b on b.order_id = o.id
  join entities e on e.id = o.entity_id
  where o.company_id = p_company and o.currency = 'TRY'
    and (select current_app_role()) in ('admin', 'muhasebe')
  group by 1, 2, 3
  having sum(o.total) > 0
  order by 1 desc, 2
$function$;
revoke execute on function public.collection_plan_periods(integer) from public, anon;
grant execute on function public.collection_plan_periods(integer) to authenticated;

CREATE OR REPLACE FUNCTION public.save_direct_collection_plan(p_company integer, p_entity integer, p_period date, p_ads numeric, p_normal numeric, p_total numeric, p_descriptions jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id integer;
  v_total numeric;
  v_vat_on_top boolean;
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
  select total, tax = 0 into v_total, v_vat_on_top from collection_plan_periods(p_company)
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
    update collection_plans set ad_target = p_ads, normal_target = p_normal, remainder_method = 'invoiced', descriptions = v_descriptions, vat_on_top = v_vat_on_top
      where id = v_id;
  else
    insert into collection_plans(company_id, entity_id, period, ad_target, normal_target, remainder_method, descriptions, vat_on_top)
    values (p_company, p_entity, p_period, p_ads, p_normal, 'invoiced', v_descriptions, v_vat_on_top) returning id into v_id;
  end if;
  return v_id;
end $function$;
