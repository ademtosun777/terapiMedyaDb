create function public.sync_outsource_payroll(p_vendor bigint, p_period date)
returns text
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  member team_members;
  payroll payroll_records;
  target numeric;
  new_cash numeric;
  new_bank numeric;
begin
  if current_app_role() is null or current_app_role() not in ('admin', 'muhasebe') then
    raise exception 'Maaş düzenleme yetkisi gerekiyor.' using errcode = '42501';
  end if;
  select t.* into member
  from outsource_vendors v join team_members t on t.id = v.team_member_id
  where v.id = p_vendor and t.payroll_enabled and t.payroll_alias_of is null;
  if not found then return 'unlinked'; end if;

  perform pg_advisory_xact_lock(164823, p_period - date '2000-01-01');
  select amount into target from outsource_payroll_suggestions(p_period)
  where team_member_id = member.id;
  if target is null or target <= 0 then return 'empty'; end if;
  if exists (select from payroll_records where team_member_id = member.id
    and period = p_period and currency = 'TRY' and source_year is not null) then
    return 'protected';
  end if;
  select * into payroll from payroll_records
  where team_member_id = member.id and period = p_period and currency = 'TRY' for update;
  if not found then
    insert into payroll_records(team_member_id, employee_name, period, currency, amount, insured)
    values (member.id, coalesce(member.payroll_name, member.full_name), p_period, 'TRY', target, false);
    return 'synced';
  end if;
  if payroll.amount = target then return 'synced'; end if;
  if exists (select from payroll_payments where payroll_id = payroll.id) then return 'protected'; end if;
  new_cash := case payroll.payment_method when 'cash' then target - payroll.official_amount else payroll.cash_amount end;
  new_bank := case when payroll.payment_method is not null then target - new_cash else payroll.bank_amount end;
  if new_cash < 0 or coalesce(new_bank, 0) + coalesce(new_cash, 0) > target
    or (payroll.payment_method is not null and new_bank < payroll.official_amount)
    or coalesce(payroll.bonus_amount, 0) > target then return 'protected'; end if;
  update payroll_records set amount = target, bank_amount = new_bank, cash_amount = new_cash where id = payroll.id;
  return 'synced';
end
$$;

create function public.sync_outsource_cost_change()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_app_role() in ('admin', 'muhasebe') then
    if tg_op = 'UPDATE' then
      if (old.vendor_id, old.period, old.currency, old.amount, old.removed)
        is not distinct from (new.vendor_id, new.period, new.currency, new.amount, new.removed) then return new; end if;
      if old.currency = 'TRY' and (old.vendor_id, old.period, old.currency)
        is distinct from (new.vendor_id, new.period, new.currency) then
        perform sync_outsource_payroll(old.vendor_id, old.period);
      end if;
    end if;
    if new.currency = 'TRY' then perform sync_outsource_payroll(new.vendor_id, new.period); end if;
  end if;
  return new;
end
$$;

create trigger sync_outsource_payroll_on_cost_change
after insert or update on public.outsource_costs
for each row execute function public.sync_outsource_cost_change();

revoke all on function public.sync_outsource_payroll(bigint,date), public.sync_outsource_cost_change() from public, anon;
grant execute on function public.sync_outsource_payroll(bigint,date) to authenticated;
