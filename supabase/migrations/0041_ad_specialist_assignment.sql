create function public.assign_ad_specialist(p_subscription int, p_user uuid, p_team_member int)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if current_app_role() is distinct from 'admin' then
    raise exception 'Reklamcı atamasını yalnızca admin yapabilir.' using errcode = '42501';
  end if;
  if not exists (select 1 from team_members where id = p_team_member and active) then
    raise exception 'Aktif bir ekip üyesi seçin.';
  end if;
  if exists (select 1 from profiles where team_member_id = p_team_member and id <> p_user) then
    raise exception 'Bu ekip üyesi başka bir kullanıcıya bağlı.';
  end if;

  update profiles set role = 'reklamci', team_member_id = p_team_member
    where id = p_user and role in ('user', 'reklamci')
      and (team_member_id is null or team_member_id = p_team_member);
  if not found then
    raise exception 'Bu kullanıcıya reklamcı yetkisi verilemedi.';
  end if;

  update subscriptions s set responsible_id = p_team_member
    from services v where s.id = p_subscription and v.id = s.service_id and v.kind = 'ads';
  if not found then
    raise exception 'Reklam aboneliği bulunamadı.';
  end if;
end $$;

revoke all on function public.assign_ad_specialist(int, uuid, int) from public, anon;
grant execute on function public.assign_ad_specialist(int, uuid, int) to authenticated;
