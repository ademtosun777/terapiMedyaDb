-- Editing and deleting payments so that debts, balances and reports follow.
--
-- Payments entered in the app are spread over orders (payment_allocations). Editing one
-- takes its spreading back, saves the change and spreads it again oldest first; other
-- advances of the customer then fill whatever was freed. Deleting does the same.
--
-- Payments imported from Google Sheets (is_legacy) never changed any debt: each order
-- carries its imported paid amount (orders.legacy_paid), and the two do not match per
-- customer. So for them only date, account and note can change; amount and currency stay.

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

create or replace function delete_payment(p_id int)
returns void
language plpgsql security invoker as $$
declare p payments%rowtype;
begin
  if (select current_app_role()) not in ('admin', 'muhasebe') then
    raise exception 'Sadece admin ve muhasebe tahsilat silebilir';
  end if;
  select * into p from payments where id = p_id for update;
  if not found then raise exception 'Tahsilat bulunamadı'; end if;
  if p.is_legacy then
    raise exception 'Sheets''ten gelen eski tahsilat silinemez (borcu etkilemiyor); gerekiyorsa notunu düzeltin';
  end if;
  delete from payments where id = p_id;            -- its allocations go with it
  perform allocate_company_advances(p.company_id); -- other advances fill the freed orders
end $$;
