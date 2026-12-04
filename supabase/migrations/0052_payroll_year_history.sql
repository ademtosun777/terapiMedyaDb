create or replace function public.payroll_recent_history(p_period date)
returns setof public.payroll_records
language sql stable security invoker set search_path = public, pg_temp as $$
  select p.*
  from payroll_records p
  where p.period between (p_period - interval '11 months')::date and p_period
  order by p.period desc, p.id desc
$$;
