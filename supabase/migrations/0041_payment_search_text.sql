-- Tahsilatlar search looks at everything on the row, not only the note:
-- ID, customer, account, amount, currency, date and note. PostgREST can filter on this
-- computed column (payments?search_text=ilike.*x*); payments_totals uses the same text.
create or replace function search_text(p payments) returns text
language sql stable security invoker set search_path = public, pg_temp as $$
  select concat_ws(' ', '#' || p.legacy_id, p.legacy_id, c.name, c.legal_name, a.name, p.currency,
                   p.amount, to_char(p.amount, 'FM999G999G990D00'), to_char(p.payment_date, 'DD.MM.YYYY'), p.notes)
  from (select 1) x
  left join companies c on c.id = p.company_id
  left join accounts a on a.id = p.account_id
$$;
grant execute on function search_text(payments) to authenticated;

create or replace function payments_totals(p_from date, p_to date, p_company int, p_notes text)
returns table (currency char(3), amount numeric)
language sql stable set search_path = public, pg_temp as $$
  select p.currency, sum(p.amount)
  from payments p
  where (p_from is null or p.payment_date >= p_from)
    and (p_to is null or p.payment_date <= p_to)
    and (p_company is null or p.company_id = p_company)
    and (p_notes is null or search_text(p) ilike '%' || p_notes || '%')
  group by p.currency
  order by case p.currency when 'TRY' then 0 when 'USD' then 1 when 'EUR' then 2 when 'GBP' then 3 else 4 end, p.currency
$$;
