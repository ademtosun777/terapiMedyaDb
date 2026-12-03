create function public.assigned_ad_spend_history()
returns table (id int, period date, spend numeric, spend_currency char(3), subscription jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.id, a.period, a.spend, a.spend_currency,
         jsonb_build_object('company_id', c.id, 'company', jsonb_build_object('name', c.name),
                            'service', jsonb_build_object('name', v.name))
  from ad_spends a
  join subscriptions s on s.id = a.subscription_id
  join companies c on c.id = s.company_id
  join services v on v.id = s.service_id
  where current_app_role() = 'reklamci' and v.kind = 'ads'
    and (a.entered_by = auth.uid() or s.responsible_id = current_team_member())
$$;

create function public.delete_ad_spend_entry(p_subscription int, p_period date)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_role app_role := current_app_role();
begin
  if v_role is null or v_role not in ('admin', 'muhasebe', 'reklamci') then
    raise exception 'Bu işlem için yetkiniz yok.' using errcode = '42501';
  end if;

  perform 1 from subscriptions s
  join services v on v.id = s.service_id
  where s.id = p_subscription and v.kind = 'ads'
    and (v_role in ('admin', 'muhasebe') or s.responsible_id = current_team_member())
  for share of s;
  if not found then
    raise exception 'Bu reklam hizmetine erişiminiz yok.' using errcode = '42501';
  end if;

  delete from ad_spends a
  where a.subscription_id = p_subscription and a.period = p_period
    and not a.locked
    and not exists (select 1 from orders o where o.ad_spend_id = a.id);
  if not found then
    raise exception 'Silinebilecek bir harcama bulunamadı. Borçlandırılmış girişler korunur.';
  end if;
end $$;

revoke all on function public.assigned_ad_spend_history() from public, anon;
revoke all on function public.delete_ad_spend_entry(int, date) from public, anon;
grant execute on function public.assigned_ad_spend_history() to authenticated;
grant execute on function public.delete_ad_spend_entry(int, date) to authenticated;
