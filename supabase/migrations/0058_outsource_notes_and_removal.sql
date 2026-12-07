alter table public.outsource_costs
  add column notes text,
  add column removed boolean not null default false;

create or replace function public.outsource_period_costs(p_period date)
returns setof public.outsource_costs
language sql stable security invoker set search_path = public, pg_temp as $$
  select c.* from outsource_costs c where c.period = p_period and not c.removed
  union all
  select previous.*
  from (
    select distinct on (c.vendor_id, c.project, c.currency) c.*
    from outsource_costs c
    join outsource_vendors v on v.id = c.vendor_id and v.repeat_recurring
    where c.kind = 'recurring' and c.period <= p_period
    order by c.vendor_id, c.project, c.currency, c.period desc
  ) previous
  where previous.period < p_period and not previous.removed
$$;
