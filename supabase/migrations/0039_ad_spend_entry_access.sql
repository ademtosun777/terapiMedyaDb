-- Ad specialists interact with assignments through the two narrow functions below.
drop policy ad_spends_reklamci_select on public.ad_spends;
drop policy ad_spends_reklamci_write on public.ad_spends;
drop policy ad_spends_reklamci_update on public.ad_spends;
drop policy subscriptions_ad_assignment_read on public.subscriptions;

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'subscriptions', 'orders', 'planned_orders', 'billing_runs', 'payments',
    'payment_allocations', 'expenses', 'accounts', 'account_openings', 'account_moves',
    'account_transfers', 'cash_counts', 'cash_count_lines', 'company_accounts',
    'collection_plans', 'collection_plan_templates', 'companies', 'contacts',
    'company_contacts', 'team_members'
  ] loop
    execute format(
      'create policy hide_from_ad_specialist on public.%I as restrictive for select to authenticated
       using ((select public.current_app_role()) is distinct from ''reklamci'')',
      table_name
    );
  end loop;
end $$;

create function public.ad_entry_assignments(p_period date)
returns table (
  subscription_id int, company_id int, company text, service text,
  currency char(3), spend numeric, locked boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.id, c.id, c.name, v.name, coalesce(a.spend_currency, s.currency),
         a.spend, coalesce(a.locked, false)
  from subscriptions s
  join companies c on c.id = s.company_id
  join services v on v.id = s.service_id
  left join ad_spends a on a.subscription_id = s.id and a.period = p_period
  where current_app_role() = 'reklamci'
    and s.responsible_id = current_team_member()
    and extract(day from p_period) = 1
    and v.kind = 'ads' and subscription_runs_in(s, p_period)
  order by c.name, v.name, s.id
$$;

create function public.save_assigned_ad_spend(p_subscription int, p_period date, p_spend numeric)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_currency char(3);
begin
  if current_app_role() is distinct from 'reklamci' then
    raise exception 'Bu işlem reklamcı rolü gerektirir.' using errcode = '42501';
  end if;
  if p_period is null or not isfinite(p_period) or extract(day from p_period) <> 1
     or p_spend is null or p_spend < 0 or p_spend in ('NaN', 'Infinity') then
    raise exception 'Geçersiz dönem veya harcama tutarı.' using errcode = '22023';
  end if;

  select s.currency into v_currency
  from subscriptions s
  join services v on v.id = s.service_id
  where s.id = p_subscription and s.responsible_id = current_team_member()
    and v.kind = 'ads' and subscription_runs_in(s, p_period)
  for share of s;
  if not found then
    raise exception 'Bu reklam hizmeti size atanmadı.' using errcode = '42501';
  end if;

  insert into ad_spends (subscription_id, period, spend, spend_currency)
    values (p_subscription, p_period, p_spend, v_currency)
  on conflict (subscription_id, period) do update set spend = excluded.spend
    where not ad_spends.locked;
  if not found then
    raise exception 'Bu dönemin harcaması kilitli.';
  end if;
end $$;

revoke all on function public.ad_entry_assignments(date) from public, anon;
revoke all on function public.save_assigned_ad_spend(int, date, numeric) from public, anon;
grant execute on function public.ad_entry_assignments(date) to authenticated;
grant execute on function public.save_assigned_ad_spend(int, date, numeric) to authenticated;
