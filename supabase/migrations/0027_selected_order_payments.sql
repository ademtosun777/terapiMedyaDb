create or replace function allocate_payment(p_payment_id int) returns numeric
language plpgsql as $$
declare
  v_pay  payments%rowtype;
  v_left numeric;
  v_ord  record;
  v_amt  numeric;
begin
  select * into v_pay from payments where id = p_payment_id for update;
  perform id from orders
    where company_id = v_pay.company_id and currency = v_pay.currency
    order by id for update;
  select unallocated into v_left from payment_unallocated where payment_id = p_payment_id;

  for v_ord in
    select o.id, b.remaining
    from orders o join order_balances b on b.order_id = o.id
    where o.company_id = v_pay.company_id
      and o.currency   = v_pay.currency
      and b.remaining  > 0
    order by o.due_date_effective, o.id
  loop
    exit when v_left <= 0;
    v_amt := least(v_left, v_ord.remaining);
    insert into payment_allocations (payment_id, order_id, amount)
    values (p_payment_id, v_ord.id, v_amt)
    on conflict (payment_id, order_id)
      do update set amount = payment_allocations.amount + excluded.amount;
    v_left := v_left - v_amt;
  end loop;

  return v_left;   -- what remains as advance
end $$;

create or replace function update_payment(p_id int, p_date date, p_currency char(3), p_amount numeric,
                                          p_account int, p_notes text)
returns numeric          -- what remains as advance
language plpgsql security invoker as $$
declare p payments%rowtype; v_left numeric := 0;
begin
  if (select current_app_role()) not in ('admin', 'muhasebe') then
    raise exception 'Sadece admin ve muhasebe tahsilat düzenleyebilir';
  end if;
  select * into p from payments where id = p_id for update;
  if not found then raise exception 'Tahsilat bulunamadı'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Tutar sıfırdan büyük olmalı'; end if;

  if p.is_legacy then
    if p_amount <> p.amount or p_currency <> p.currency then
      raise exception 'Sheets''ten gelen eski tahsilatın tutarı ve para birimi değiştirilemez (borç sipariş bazında taşındı)';
    end if;
    update payments set payment_date = p_date, account_id = p_account, notes = nullif(btrim(p_notes), '')
    where id = p_id;
    return 0;
  end if;

  if p_account is null then raise exception 'Hesap seçin'; end if;
  if exists (select 1 from payment_allocations where payment_id = p_id and is_manual) then
    if p_amount <> p.amount or p_currency <> p.currency then
      raise exception 'Selected-order payments must keep their original amount and currency';
    end if;
    update payments set payment_date = p_date, account_id = p_account,
      notes = nullif(btrim(p_notes), ''),
      fx_rate = case when p.currency = 'TRY' then 1 else fx_rate_for(p.currency, p_date) end
    where id = p_id;
    return 0;
  end if;
  delete from payment_allocations where payment_id = p_id;
  update payments set payment_date = p_date, currency = p_currency, amount = p_amount, account_id = p_account,
                      notes = nullif(btrim(p_notes), ''),
                      fx_rate = case when p_currency = 'TRY' then 1 else fx_rate_for(p_currency, p_date) end
  where id = p_id;
  if p.auto_allocate then
    v_left := allocate_payment(p_id);
  else
    v_left := p_amount;
  end if;
  perform allocate_company_advances(p.company_id);
  return coalesce((select unallocated from payment_unallocated where payment_id = p_id), v_left);
end $$;


create function record_selected_order_payment(
  p_company integer, p_account integer, p_date date, p_currency char(3),
  p_total numeric, p_order_ids integer[], p_notes text
) returns integer
language plpgsql security invoker as $$
declare
  v_count integer;
  v_total numeric;
  v_payment integer;
begin
  if coalesce(current_app_role() not in ('admin', 'muhasebe'), true) then
    raise exception 'Only finance roles can record payments';
  end if;
  if coalesce(cardinality(p_order_ids), 0) = 0 or p_total is null or p_total <= 0
     or p_date is null or p_currency is null
     or not exists (select 1 from accounts where id = p_account and active) then
    raise exception 'Select open orders and an active account';
  end if;

  perform id from orders where id = any(p_order_ids) and company_id = p_company
    and currency = p_currency order by id for update;

  select count(*), sum(b.remaining) into v_count, v_total
  from orders o join order_balances b on b.order_id = o.id
  where o.id = any(p_order_ids) and o.company_id = p_company
    and o.currency = p_currency and b.remaining > 0.05;

  if v_count <> cardinality(p_order_ids) or v_total is distinct from p_total then
    raise exception 'Order balances changed. Refresh the customer card and try again';
  end if;

  insert into payments (company_id, account_id, payment_date, currency, amount, notes, auto_allocate)
  values (p_company, p_account, p_date, p_currency, v_total, nullif(btrim(p_notes), ''), false)
  returning id into v_payment;

  insert into payment_allocations (payment_id, order_id, amount, is_manual)
  select v_payment, b.order_id, b.remaining, true
  from order_balances b where b.order_id = any(p_order_ids);
  return v_payment;
end $$;

revoke execute on function record_selected_order_payment(integer, integer, date, character, numeric, integer[], text) from public;
grant execute on function record_selected_order_payment(integer, integer, date, character, numeric, integer[], text) to authenticated;
