alter table public.outsource_vendors
  add column repeat_recurring boolean not null default false;

update public.outsource_vendors set repeat_recurring = true
where name in ('Grapi Medya', 'Gizem Agna Design');

create function public.outsource_period_costs(p_period date)
returns setof public.outsource_costs
language sql stable security invoker set search_path = public, pg_temp as $$
  select c.* from outsource_costs c where c.period = p_period
  union all
  select previous.*
  from (
    select distinct on (c.vendor_id, c.project, c.currency) c.*
    from outsource_costs c
    join outsource_vendors v on v.id = c.vendor_id and v.repeat_recurring
    where c.kind = 'recurring' and c.period <= p_period
    order by c.vendor_id, c.project, c.currency, c.period desc
  ) previous
  where previous.period < p_period
$$;

create function public.outsource_payroll_suggestions(p_period date)
returns table(team_member_id int, amount numeric)
language sql stable security invoker set search_path = public, pg_temp as $$
  select v.team_member_id, sum(c.amount)
  from outsource_period_costs(p_period) c
  join outsource_vendors v on v.id = c.vendor_id
  where v.repeat_recurring and v.team_member_id is not null and c.currency = 'TRY'
  group by v.team_member_id
$$;

revoke all on function public.outsource_period_costs(date), public.outsource_payroll_suggestions(date) from public, anon;
grant execute on function public.outsource_period_costs(date), public.outsource_payroll_suggestions(date) to authenticated;
