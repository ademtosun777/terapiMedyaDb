create function public.payroll_recent_history(p_period date)
returns setof public.payroll_records
language sql stable security invoker set search_path = public, pg_temp as $$
  with ranked as (
    select p.id, dense_rank() over (
      partition by p.team_member_id, case when p.team_member_id is null then p.employee_name end
      order by p.period desc
    ) as month_rank
    from payroll_records p where p.period <= p_period
  )
  select p.*
  from ranked r join payroll_records p on p.id = r.id
  where r.month_rank <= 8
  order by p.period desc, p.id desc
$$;

revoke all on function public.payroll_recent_history(date) from public, anon;
grant execute on function public.payroll_recent_history(date) to authenticated;
