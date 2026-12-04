create or replace function public.record_payroll_payment(p_payroll bigint, p_component text, p_account int, p_date date, p_lines jsonb, p_request uuid, p_allow_cash_rounding boolean default false)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
  payroll payroll_records;
  account accounts;
  item record;
  category int;
  expense int;
  employee_rate numeric;
  settlement_rate numeric;
  credited numeric;
  remaining numeric;
  total numeric := 0;
  payment_note text;
  final_payment bigint;
  delta numeric;
begin
  if current_app_role() is null or current_app_role() not in ('admin', 'muhasebe') then
    raise exception 'Maaş ödemesi kaydetme yetkisi gerekiyor.' using errcode = '42501';
  end if;
  if p_request is null or p_date is null or not isfinite(p_date) or p_date > (now() at time zone 'Europe/Istanbul')::date
    or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 8 then
    raise exception 'Ödeme tarihi veya ödeme tutarları geçersiz.';
  end if;

  select * into payroll from payroll_records where id = p_payroll for update;
  if not found or payroll.payment_method is null then raise exception 'Önce maaş planını kaydedin.'; end if;
  select sum(pp.credited + pp.settlement_delta) into credited from payroll_payments pp
    where pp.payroll_id = p_payroll and pp.component = p_component and pp.request_id = p_request;
  if credited is not null then return credited; end if;
  select * into account from accounts where id = p_account and active for share;
  if not found then raise exception 'Aktif bir ödeme hesabı seçin.'; end if;
  if p_component = 'cash' then
    if account.kind <> 'cash' then raise exception 'Elden maaş ödemesi için aktif bir kasa hesabı seçin.'; end if;
  elsif account.kind = 'cash' or (p_component in ('official', 'sgk') and (
    account.kind <> 'bank' or account.entity_id is distinct from (select id from entities where name = 'Terapi Medya')
  )) then
    raise exception 'Bu kalem için uygun bir banka hesabı seçin.';
  end if;

  select payroll_component(payroll, p_component) - coalesce(sum(pp.credited + pp.settlement_delta), 0)
    into remaining from payroll_payments pp where pp.payroll_id = p_payroll and pp.component = p_component;
  if remaining is null or remaining <= 0 then raise exception 'Bu kalemde ödenecek bakiye yok.'; end if;
  select id into strict category from lookups
    where type = 'expense_category' and name = case when p_component = 'sgk' then 'SGK Personel Vergisi' else 'Maaş' end;
  employee_rate := case when payroll.currency = 'TRY' then 1 else (
    select rate_try from exchange_rates where currency = payroll.currency and rate_date <= p_date order by rate_date desc limit 1
  ) end;
  if employee_rate is null or employee_rate <= 0 then raise exception 'Maaş para biriminin kuru bulunamadı.'; end if;
  payment_note := case p_component when 'official' then 'Resmî havale' when 'transfer' then 'Kalan havale'
    when 'cash' then 'Elden maaş' else 'SGK gideri' end;
  for item in select * from jsonb_to_recordset(p_lines) as r(currency char(3), amount numeric)
  loop
    if item.amount is null or item.amount <= 0 or item.amount > 999999999999.99
      or item.amount <> round(item.amount, 2) then raise exception 'Geçerli bir ödeme tutarı girin.'; end if;
    settlement_rate := case when item.currency = 'TRY' then 1 else (
      select rate_try from exchange_rates where currency = item.currency and rate_date <= p_date order by rate_date desc limit 1
    ) end;
    if settlement_rate is null or settlement_rate <= 0 then raise exception 'Ödeme para biriminin kuru bulunamadı.'; end if;
    credited := round(item.amount * settlement_rate / employee_rate, 2);
    total := total + credited;
    if credited <= 0 then raise exception 'Ödeme tutarı kalan borcu aşıyor veya çok küçük.'; end if;
    insert into expenses (category_id, account_id, entity_id, expense_date, currency, fx_rate, amount, team_member_id, notes, created_by, payroll_linked)
    values (category, account.id, account.entity_id, p_date, item.currency, settlement_rate, item.amount,
      payroll.team_member_id, payment_note || ' · ' || payroll.employee_name || ' · ' || to_char(payroll.period, 'YYYY-MM'), auth.uid(), true)
    returning id into expense;
    insert into payroll_payments(payroll_id, expense_id, component, credited, request_id)
      values(p_payroll, expense, p_component, credited, p_request) returning id into final_payment;
  end loop;
  delta := remaining - total;
  if p_allow_cash_rounding and p_component = 'cash' and payroll.currency = 'TRY' and abs(delta) <= 100 then
    update payroll_payments set settlement_delta = delta where id = final_payment;
    return remaining;
  end if;
  if total > remaining then raise exception 'Ödeme tutarı kalan borcu aşıyor.'; end if;
  return total;
end $$;
