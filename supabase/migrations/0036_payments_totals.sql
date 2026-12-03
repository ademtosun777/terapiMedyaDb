create function public.payments_totals(p_from date, p_to date, p_company integer, p_notes text)
returns table(currency char(3), amount numeric)
language sql stable security invoker set search_path = public, pg_temp as $$
  select p.currency, sum(p.amount)
  from payments p
  where (p_from is null or p.payment_date >= p_from)
    and (p_to is null or p.payment_date <= p_to)
    and (p_company is null or p.company_id = p_company)
    and (p_notes is null or p.notes ilike '%' || p_notes || '%')
  group by p.currency
  order by case p.currency when 'TRY' then 0 when 'USD' then 1 when 'EUR' then 2 when 'GBP' then 3 else 4 end, p.currency
$$;
revoke execute on function public.payments_totals(date,date,integer,text) from public;
grant execute on function public.payments_totals(date,date,integer,text) to authenticated;
