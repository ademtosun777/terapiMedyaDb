-- Yalın Dental (old CID 299) payment of 02.12.2026, as the user asked: TRY 185.895,36,
-- paid as 3.688,09 USD into Terapi-Dubai. Entered as a TRY payment into Terapi-Dubai
-- (clears the TRY debt, oldest orders first) plus an exchange inside Terapi-Dubai
-- TRY 185.895,36 → USD 3.688,09, so the account holds the USD that actually arrived.
do $$
declare v_dubai int := (select id from accounts where name = 'Terapi-Dubai');
begin
  if exists (select 1 from payments where company_id = 295 and payment_date = '2026-12-02' and amount = 185895.36) then
    raise notice 'already entered'; return;
  end if;
  insert into payments (company_id, entity_id, account_id, payment_date, currency, amount, notes, auto_allocate, is_legacy)
  values (295, 1, v_dubai, '2026-12-02', 'TRY', 185895.36,
          '3.688,09 USD – Dubai · İlgili kişi: Hüseyin – Gözdem Aslantürk', true, false);
  insert into account_transfers (from_account, to_account, from_currency, to_currency, transfer_date, amount, to_amount, notes)
  values (v_dubai, v_dubai, 'TRY', 'USD', '2026-12-02', 185895.36, 3688.09, 'Yalın Dental tahsilatı USD olarak geldi');
end $$;
