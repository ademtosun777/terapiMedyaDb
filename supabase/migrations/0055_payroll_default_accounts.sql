alter table public.payroll_settings
  add column transfer_account_id int references public.accounts(id) on delete set null,
  add column cash_account_id int references public.accounts(id) on delete set null;

update public.payroll_settings
set transfer_account_id = (select id from public.accounts where name = 'Terapi-INGBank' and active and kind = 'bank'),
    cash_account_id = (select id from public.accounts where name = 'Terapi Ankara Şube' and active and kind = 'cash')
where id = 1;

create function public.guard_payroll_default_accounts()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and current_app_role() is distinct from 'admin'::public.app_role
    and (new.transfer_account_id is distinct from old.transfer_account_id
      or new.cash_account_id is distinct from old.cash_account_id) then
    raise exception 'Varsayılan maaş hesabını yalnızca yönetici değiştirebilir.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger guard_payroll_default_accounts
before update of transfer_account_id, cash_account_id on public.payroll_settings
for each row execute function public.guard_payroll_default_accounts();

create function public.set_payroll_default_account(p_account int, p_transfer boolean, p_cash boolean)
returns void
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  selected_account accounts;
begin
  if current_app_role() is distinct from 'admin'::public.app_role then
    raise exception 'Varsayılan maaş hesabını yalnızca yönetici değiştirebilir.' using errcode = '42501';
  end if;

  select * into strict selected_account from accounts where id = p_account for share;
  if p_transfer and (not selected_account.active or selected_account.kind <> 'bank') then
    raise exception 'Maaş havalesi için aktif bir banka hesabı seçin.';
  end if;
  if p_cash and (not selected_account.active or selected_account.kind <> 'cash') then
    raise exception 'Nakit maaş ödemesi için aktif bir kasa seçin.';
  end if;

  update payroll_settings
  set transfer_account_id = case when p_transfer then p_account
      when transfer_account_id = p_account then null else transfer_account_id end,
      cash_account_id = case when p_cash then p_account
      when cash_account_id = p_account then null else cash_account_id end
  where id = 1;
end;
$$;

revoke all on function public.set_payroll_default_account(int, boolean, boolean) from public, anon;
grant execute on function public.set_payroll_default_account(int, boolean, boolean) to authenticated;
