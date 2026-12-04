alter table public.team_members add column payroll_enabled boolean not null default true;
update public.team_members set payroll_enabled = false
where id = 125 and lower(trim(full_name)) = 'terapi medya';

create or replace function public.payroll_canonical_member() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare member team_members;
begin
  if new.team_member_id is not null and new.source_year is null then
    select * into member from team_members where id = new.team_member_id;
    if not member.payroll_enabled then
      raise exception 'Bu ekip kaydı maaş listesine dahil değil.';
    end if;
    if member.payroll_alias_of is not null then
      raise exception 'Bu personel için birleşik maaş kaydını kullanın.';
    end if;
    new.employee_name := coalesce(member.payroll_name, new.employee_name);
  end if;
  return new;
end $$;
