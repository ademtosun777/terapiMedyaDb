-- Tahsilat received in another currency, valued at an exchange rate.
--  * p_received_amount (e.g. 1.100 GBP) × p_rate = credit in the order currency (e.g. TRY).
--  * With selected orders: the credit closes them oldest due date first; any extra stays as an
--    advance. p_close_full = true closes the selected orders completely whatever the rate gives
--    (the user decides that the currency difference is written off).
--  * Without selected orders (Tahsilat +): the credit is allocated automatically like any payment.
--  * The account gets an exchange order currency -> received currency, so it holds what arrived.
-- Replaces record_selected_order_payment_fx (0064), which priced the payment from the selection.
drop function if exists record_selected_order_payment_fx(int, int, date, char, numeric, int[], text, char, numeric);

create or replace function record_foreign_payment(
  p_company int, p_account int, p_date date, p_currency char(3), p_order_ids int[],
  p_received_currency char(3), p_received_amount numeric, p_rate numeric, p_close_full boolean, p_notes text)
returns int language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_value numeric; v_credit numeric; v_open numeric; v_left numeric; v_payment int; v_company text; r record;
begin
  if coalesce(current_app_role() not in ('admin', 'muhasebe'), true) then
    raise exception 'Only finance roles can record payments';
  end if;
  if p_received_currency is null or p_received_currency = p_currency then
    raise exception 'Received currency must differ from the debt currency';
  end if;
  if coalesce(p_received_amount, 0) <= 0 or coalesce(p_rate, 0) <= 0 then
    raise exception 'Enter the amount received and the rate';
  end if;
  if p_date is null or not exists (select 1 from accounts where id = p_account and active) then
    raise exception 'Choose a date and an active account';
  end if;
  v_value := round(p_received_amount * p_rate, 2);

  if coalesce(cardinality(p_order_ids), 0) > 0 then
    perform id from orders where id = any(p_order_ids) and company_id = p_company
      and currency = p_currency order by id for update;
    select coalesce(sum(b.remaining), 0) into v_open
    from orders o join order_balances b on b.order_id = o.id
    where o.id = any(p_order_ids) and o.company_id = p_company and o.currency = p_currency and b.remaining > 0.05;
    if v_open <= 0 then raise exception 'Order balances changed. Refresh the customer card and try again'; end if;
    v_credit := case when p_close_full then v_open else v_value end;
  else
    if p_close_full then raise exception 'Select orders to close them fully'; end if;
    v_credit := v_value;
  end if;

  select name into v_company from companies where id = p_company;
  insert into payments (company_id, account_id, payment_date, currency, amount, notes, auto_allocate)
  values (p_company, p_account, p_date, p_currency, v_credit,
          concat_ws(' · ', nullif(btrim(p_notes), ''),
            translate(to_char(p_received_amount, 'FM999G999G990D00'), ',.', '.,') || ' ' || p_received_currency
            || ' (kur ' || translate(to_char(p_rate, 'FM999G990D0000'), ',.', '.,') || ')'
            || case when p_close_full and v_credit <> v_value then ' · tam kapatıldı' else '' end),
          coalesce(cardinality(p_order_ids), 0) = 0)
  returning id into v_payment;

  if coalesce(cardinality(p_order_ids), 0) > 0 then
    v_left := v_credit;
    for r in select b.order_id, b.remaining from orders o join order_balances b on b.order_id = o.id
             where o.id = any(p_order_ids) and b.remaining > 0.05
             order by o.due_date_effective, o.order_date, o.id loop
      exit when v_left <= 0.004;
      insert into payment_allocations (payment_id, order_id, amount, is_manual)
      values (v_payment, r.order_id, least(r.remaining, v_left), true);
      v_left := v_left - least(r.remaining, v_left);
    end loop;
  end if;

  insert into account_transfers (from_account, to_account, from_currency, to_currency, transfer_date, amount, to_amount, notes)
  values (p_account, p_account, p_currency, p_received_currency, p_date, v_credit, p_received_amount,
          coalesce(v_company, 'Tahsilat') || ' tahsilatı ' || p_received_currency || ' olarak geldi');
  return v_payment;
end $$;
grant execute on function record_foreign_payment(int, int, date, char, int[], char, numeric, numeric, boolean, text) to authenticated;
