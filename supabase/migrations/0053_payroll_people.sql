create function public.payroll_people()
returns table (report_key text, name text)
language sql stable security invoker set search_path = public, pg_temp as $$
  select 'ekip-' || t.id, coalesce(t.payroll_name, t.full_name)
  from team_members t
  where (select current_app_role()) in ('admin', 'muhasebe')
    and t.payroll_alias_of is null
    and ((t.payroll_enabled and t.active) or exists (select from payroll_records p where p.team_member_id = t.id))
  union all
  select 'arsiv-' || min(p.id), p.employee_name from payroll_records p
  where p.team_member_id is null
  group by p.employee_name
  order by 2, 1
$$;

revoke all on function public.payroll_people() from public, anon;
grant execute on function public.payroll_people() to authenticated;
