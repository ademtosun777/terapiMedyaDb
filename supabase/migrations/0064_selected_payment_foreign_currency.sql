-- Tahsilat in another currency against selected orders (e.g. TRY orders paid in GBP).
-- The selected orders are closed in their own currency (record_selected_order_payment),
-- and the same account gets an exchange from that currency to the money that arrived,
-- so the account balance shows what was actually received. One transaction: both or neither.
create or replace function record_selected_order_payment_fx(
  p_company int, p_account int, p_date date, p_currency char(3), p_total numeric,
  p_order_ids int[], p_notes text, p_received_currency char(3), p_received_amount numeric)
returns int language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_payment int; v_company text;
begin
  if p_received_currency is null or p_received_currency = p_currency then
    raise exception 'Received currency must differ from the order currency';
  end if;
  if coalesce(p_received_amount, 0) <= 0 then raise exception 'Received amount must be positive'; end if;
  select name into v_company from companies where id = p_company;
  v_payment := record_selected_order_payment(p_company, p_account, p_date, p_currency, p_total, p_order_ids,
    concat_ws(' · ', p_notes, translate(to_char(p_received_amount, 'FM999G999G990D00'), ',.', '.,') || ' ' || p_received_currency || ' olarak geldi'));
  insert into account_transfers (from_account, to_account, from_currency, to_currency, transfer_date, amount, to_amount, notes)
  values (p_account, p_account, p_currency, p_received_currency, p_date, p_total, p_received_amount,
          coalesce(v_company, 'Tahsilat') || ' tahsilatı ' || p_received_currency || ' olarak geldi');
  return v_payment;
end $$;
grant execute on function record_selected_order_payment_fx(int, int, date, char, numeric, int[], text, char, numeric) to authenticated;
