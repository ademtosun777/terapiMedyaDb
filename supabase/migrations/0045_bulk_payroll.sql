create or replace function public.save_payroll_month(p_period date, p_rows jsonb)
returns int language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  item record;
  saved int := 0;
begin
  if coalesce(current_app_role() in ('admin', 'muhasebe'), false) is false then
    raise exception 'Maaş düzenleme yetkisi gerekiyor.' using errcode = '42501';
  end if;
  if p_period is null or not isfinite(p_period) or extract(day from p_period) <> 1 then
    raise exception 'Geçerli bir maaş dönemi seçin.';
  end if;
  perform pg_advisory_xact_lock(164823, p_period - date '2000-01-01');

  for item in
    select * from jsonb_to_recordset(p_rows) as r(
      id bigint, team_member_id int, currency char(3), amount numeric, insured boolean,
      bank_amount numeric, cash_amount numeric, bonus_amount numeric, original jsonb
    )
  loop
    if item.id is null then
      insert into payroll_records (
        team_member_id, employee_name, period, currency, amount, insured, bank_amount, cash_amount, bonus_amount
      )
      select t.id, t.full_name, p_period, item.currency, item.amount, item.insured,
        item.bank_amount, item.cash_amount, item.bonus_amount
      from team_members t
      where t.id = item.team_member_id
        and not exists (
          select from payroll_records p where p.team_member_id = t.id and p.period = p_period and p.currency = item.currency
        );
    else
      update payroll_records p
      set currency = item.currency, amount = item.amount, insured = item.insured,
          bank_amount = item.bank_amount, cash_amount = item.cash_amount, bonus_amount = item.bonus_amount
      where p.id = item.id and p.period = p_period and to_jsonb(p) = item.original;
    end if;

    if not found then
      raise exception 'Maaş kaydı değişmiş veya aynı dönem için zaten var. Listeyi yenileyip tekrar deneyin.';
    end if;
    saved := saved + 1;
  end loop;
  return saved;
end $$;

revoke all on function public.save_payroll_month(date, jsonb) from public, anon;
grant execute on function public.save_payroll_month(date, jsonb) to authenticated;
