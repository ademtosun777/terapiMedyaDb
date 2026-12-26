-- Collection plan: a part can also be paid in another currency. The debt goes down in TRY at the given rate
-- through record_collection_plan_payment (same checks), and the account keeps the money that really came in.
create function public.record_collection_plan_foreign_payment(
  p_plan int, p_part text, p_account int, p_date date, p_received_currency char(3), p_received_amount numeric,
  p_rate numeric, p_close_full boolean, p_notes text, p_request uuid)
returns int language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_value numeric; v_credit numeric; v_payment int; v_plan record;
begin
  if coalesce(current_app_role() not in ('admin', 'muhasebe'), true) then
    raise exception 'Only finance roles can record payments';
  end if;
  if p_received_currency is null or p_received_currency = 'TRY' then
    raise exception 'Received currency must differ from the debt currency';
  end if;
  if coalesce(p_received_amount, 0) <= 0 or coalesce(p_rate, 0) <= 0 or p_request is null then
    raise exception 'Enter the amount received and the rate';
  end if;

  -- The same request sent twice must not book the money twice.
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 0));
  select id into v_payment from payments where collection_request_id = p_request;
  if found then return v_payment; end if;

  select o.*, c.name as company into strict v_plan
  from collection_plan_overview o join companies c on c.id = o.company_id where o.id = p_plan;
  if v_plan.vat_on_top and p_part <> 'cash' and (p_part = 'ads' or v_plan.remainder_method <> 'cash') then
    raise exception 'Parts with VAT on top are recorded in TRY';
  end if;
  v_value := round(p_received_amount * p_rate, 2);
  v_credit := case when p_close_full then least(v_plan.remaining, case p_part
      when 'ads' then v_plan.ad_amount - v_plan.ad_paid
      when 'cash' then v_plan.cash_amount - v_plan.cash_paid
      else v_plan.remainder_amount - v_plan.remainder_paid end)
    else v_value end;

  v_payment := record_collection_plan_payment(p_plan, p_part, p_account, p_date, v_credit,
    concat_ws(' · ', nullif(btrim(p_notes), ''),
      translate(to_char(p_received_amount, 'FM999G999G990D00'), ',.', '.,') || ' ' || p_received_currency
      || ' · kesilen kur ' || translate(to_char(v_credit / p_received_amount, 'FM999G990D0000'), ',.', '.,')
      || case when p_close_full and v_credit <> v_value
           then ' (tam kapatıldı; günün kuru ' || translate(to_char(p_rate, 'FM999G990D0000'), ',.', '.,') || ')' else '' end),
    p_request);

  insert into account_transfers (from_account, to_account, from_currency, to_currency, transfer_date, amount, to_amount, notes)
  values (p_account, p_account, 'TRY', p_received_currency, p_date, v_credit, p_received_amount,
          coalesce(v_plan.company, 'Tahsilat') || ' tahsilatı ' || p_received_currency || ' olarak geldi');
  return v_payment;
end $$;
revoke all on function public.record_collection_plan_foreign_payment(int, text, int, date, char, numeric, numeric, boolean, text, uuid) from public, anon;
grant execute on function public.record_collection_plan_foreign_payment(int, text, int, date, char, numeric, numeric, boolean, text, uuid) to authenticated;
