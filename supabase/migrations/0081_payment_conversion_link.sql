-- Payment in a different currency: the account conversion (debt currency out, received currency in) now belongs
-- to its payment. Deleting the payment deletes it, editing the payment updates it.
-- It also makes these payments work for the accounting role, which may not write account_transfers directly.

alter table public.account_transfers add column payment_id int unique references public.payments(id) on delete cascade;

-- Conversions booked so far, matched to their payment.
update public.account_transfers t set payment_id = p.id
from public.payments p
where t.from_account = t.to_account and t.notes like '%tahsilatı % olarak geldi'
  and p.account_id = t.from_account and p.amount = t.amount and p.payment_date = t.transfer_date and p.currency = t.from_currency
  and p.created_at = t.created_at;

-- Books the received currency of one payment; everything else is taken from the payment itself.
create function public.book_received_currency(p_payment int, p_currency char(3), p_amount numeric)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_app_role() not in ('admin', 'muhasebe'), true) then
    raise exception 'Only finance roles can record payments';
  end if;
  if p_currency is null or coalesce(p_amount, 0) <= 0 then raise exception 'Enter the amount received'; end if;
  insert into account_transfers (payment_id, from_account, to_account, from_currency, to_currency, transfer_date, amount, to_amount, notes)
  select p.id, p.account_id, p.account_id, p.currency, p_currency, p.payment_date, p.amount, p_amount,
         c.name || ' tahsilatı ' || p_currency || ' olarak geldi'
  from payments p join companies c on c.id = p.company_id
  where p.id = p_payment and p.currency <> p_currency;
  if not found then raise exception 'Received currency must differ from the debt currency'; end if;
end $$;
revoke all on function public.book_received_currency(int, char, numeric) from public, anon;
grant execute on function public.book_received_currency(int, char, numeric) to authenticated;

-- An edited payment keeps the money that came in; the date, account, debt amount and applied rate follow the edit.
create function public.payment_conversion_follow()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t account_transfers%rowtype;
begin
  select * into t from account_transfers where payment_id = new.id;
  if not found then return new; end if;
  if new.currency = t.to_currency then
    -- Now recorded directly in the received currency: nothing left to convert.
    delete from account_transfers where id = t.id;
    return new;
  end if;
  update account_transfers set from_account = new.account_id, to_account = new.account_id, transfer_date = new.payment_date,
    from_currency = new.currency, amount = new.amount where id = t.id;
  if new.amount <> old.amount or new.currency <> old.currency then
    new.notes := regexp_replace(new.notes, 'kesilen kur [0-9.,]+( \(tam kapatıldı[^)]*\))?',
      'kesilen kur ' || translate(to_char(new.amount / t.to_amount, 'FM999G990D0000'), ',.', '.,'));
  end if;
  return new;
end $$;
revoke all on function public.payment_conversion_follow() from public, anon, authenticated;
create trigger payments_conversion_follow before update of payment_date, account_id, currency, amount on public.payments
  for each row execute function public.payment_conversion_follow();

-- Same functions as in 0066 and 0080; only the booking of the conversion changed.
create or replace function public.record_foreign_payment(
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
    if p_close_full then
      select coalesce(sum(remaining), 0) into v_credit from order_balances
      where company_id = p_company and currency = p_currency and remaining > 0.05;
      if v_credit <= 0 then raise exception 'No open debt in this currency'; end if;
    else
      v_credit := v_value;
    end if;
  end if;

  select name into v_company from companies where id = p_company;
  insert into payments (company_id, account_id, payment_date, currency, amount, notes, auto_allocate)
  values (p_company, p_account, p_date, p_currency, v_credit,
          concat_ws(' · ', nullif(btrim(p_notes), ''),
            translate(to_char(p_received_amount, 'FM999G999G990D00'), ',.', '.,') || ' ' || p_received_currency
            || ' · kesilen kur ' || translate(to_char(v_credit / p_received_amount, 'FM999G990D0000'), ',.', '.,')
            || case when p_close_full and v_credit <> v_value
                 then ' (tam kapatıldı; günün kuru ' || translate(to_char(p_rate, 'FM999G990D0000'), ',.', '.,') || ')' else '' end),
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

  perform book_received_currency(v_payment, p_received_currency, p_received_amount);
  return v_payment;
end $$;

create or replace function public.record_collection_plan_foreign_payment(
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

  perform book_received_currency(v_payment, p_received_currency, p_received_amount);
  return v_payment;
end $$;

-- Account movements: a payment in a different currency is one line, in the money that really came in
-- (240 GBP in), instead of TRY in, TRY out and GBP in. Balances do not change.
create or replace view public.account_movements with (security_invoker = true) as
WITH m AS (
         SELECT p.account_id,
            p.payment_date AS day,
            'payment'::text AS kind,
            p.id AS ref_id,
            c.name AS description,
            p.notes,
            COALESCE(fx.to_amount, p.amount) AS amount_in,
            0::numeric AS amount_out,
            COALESCE(fx.to_currency, p.currency) AS currency
           FROM payments p
             JOIN companies c ON c.id = p.company_id
             LEFT JOIN account_transfers fx ON fx.payment_id = p.id
          WHERE p.account_id IS NOT NULL
        UNION ALL
         SELECT e.account_id,
            e.expense_date,
            'expense'::text,
            e.id,
            (t.name || ' / '::text) || k.name,
            e.notes,
            0,
            e.amount,
            e.currency
           FROM expenses e
             JOIN lookups k ON k.id = e.category_id
             JOIN lookups t ON t.id = k.parent_id
          WHERE e.account_id IS NOT NULL
        UNION ALL
         SELECT x.from_account,
            x.transfer_date,
            'transfer_out'::text,
            x.id,
                CASE
                    WHEN x.from_account = x.to_account THEN (x.from_currency::text || ' → '::text) || x.to_currency::text
                    ELSE a.name
                END AS name,
            x.notes,
            0,
            x.amount,
            x.from_currency
           FROM account_transfers x
             JOIN accounts a ON a.id = x.to_account
          WHERE x.payment_id IS NULL
        UNION ALL
         SELECT x.to_account,
            x.transfer_date,
            'transfer_in'::text,
            x.id,
                CASE
                    WHEN x.from_account = x.to_account THEN (x.from_currency::text || ' → '::text) || x.to_currency::text
                    ELSE a.name
                END AS name,
            x.notes,
            x.to_amount,
            0,
            x.to_currency
           FROM account_transfers x
             JOIN accounts a ON a.id = x.from_account
          WHERE x.payment_id IS NULL
        UNION ALL
         SELECT mv.account_id,
            mv.move_date,
            'move'::text,
            mv.id,
            NULL::text,
            mv.notes,
            GREATEST(mv.amount, 0::numeric) AS "greatest",
            GREATEST(- mv.amount, 0::numeric) AS "greatest",
            mv.currency
           FROM account_moves mv
        )
 SELECT m.account_id,
    m.day,
    m.kind,
    m.ref_id,
    m.description,
    m.notes,
    m.amount_in,
    m.amount_out,
    m.currency
   FROM m
     LEFT JOIN account_openings o ON o.account_id = m.account_id AND o.currency = m.currency
  WHERE (( SELECT current_app_role() AS current_app_role)) IS DISTINCT FROM 'muhasebe'::app_role AND (o.opening_date IS NULL OR m.day >= o.opening_date);
