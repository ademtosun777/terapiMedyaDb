alter table public.team_members
  add column payroll_name text,
  add column payroll_alias_of int references public.team_members(id),
  add constraint payroll_alias_not_self check (id <> payroll_alias_of);

create function public.payroll_canonical_member() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  member team_members;
begin
  if new.team_member_id is not null and new.source_year is null then
    select * into member from team_members where id = new.team_member_id;
    if member.payroll_alias_of is not null then
      raise exception 'Bu personel için birleşik maaş kaydını kullanın.';
    end if;
    new.employee_name := coalesce(member.payroll_name, new.employee_name);
  end if;
  return new;
end $$;
create trigger payroll_canonical_member before insert or update of team_member_id on public.payroll_records
for each row execute function public.payroll_canonical_member();
