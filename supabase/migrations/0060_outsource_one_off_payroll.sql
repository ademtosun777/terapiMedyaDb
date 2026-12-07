create or replace function public.outsource_payroll_suggestions(p_period date)
returns table(team_member_id int, amount numeric)
language sql stable security invoker set search_path = public, pg_temp as $$
  select v.team_member_id, sum(c.amount)
  from outsource_period_costs(p_period) c
  join outsource_vendors v on v.id = c.vendor_id
  where v.team_member_id is not null and c.currency = 'TRY'
  group by v.team_member_id
$$;
