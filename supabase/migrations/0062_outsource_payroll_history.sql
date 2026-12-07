create function public.outsource_payroll_history(p_member int)
returns table(period date, project text, kind text, currency char(3), amount numeric)
language sql stable security invoker set search_path = public, pg_temp as $$
  select periods.period,
    case when s.id is not null then
      concat(comp.name, ' - ', case when svc.name = 'Sosyal Medya Ynt.Dnş.' then 'Sosyal Medya Danışmanlığı' else svc.name end)
      else c.project end,
    c.kind, c.currency, c.amount
  from (
    select distinct p.period from payroll_records p where p.team_member_id = p_member
  ) periods
  join outsource_vendors v on v.team_member_id = p_member
  cross join lateral outsource_period_costs(periods.period) c
  left join subscriptions s on s.id = c.subscription_id
  left join companies comp on comp.id = s.company_id
  left join services svc on svc.id = s.service_id
  where c.vendor_id = v.id
  order by periods.period desc, c.kind desc, c.project
$$;

revoke all on function public.outsource_payroll_history(int) from public, anon;
grant execute on function public.outsource_payroll_history(int) to authenticated;
