-- Bir ayın tüm açık SGK giderlerini tek seferde öder (her kayıt için ayrı gider satırı yazılır).
create or replace function public.pay_payroll_sgk_month(p_period date, p_account int, p_date date)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
  rec record;
  total numeric := 0;
begin
  if current_app_role() is null or current_app_role() not in ('admin', 'muhasebe') then
    raise exception 'SGK ödemesi kaydetme yetkisi gerekiyor.' using errcode = '42501';
  end if;
  for rec in
    select r.id, r.currency, r.sgk_cost - coalesce((select sum(pp.credited + pp.settlement_delta) from payroll_payments pp
      where pp.payroll_id = r.id and pp.component = 'sgk'), 0) as remaining
    from payroll_records r
    where r.period = p_period and r.payment_method is not null and r.sgk_cost > 0
    order by r.id
  loop
    continue when rec.remaining <= 0;
    total := total + public.record_payroll_payment(rec.id, 'sgk', p_account, p_date,
      jsonb_build_array(jsonb_build_object('currency', rec.currency, 'amount', round(rec.remaining, 2))), gen_random_uuid());
  end loop;
  if total = 0 then raise exception 'Bu ayda ödenecek SGK gideri yok.'; end if;
  return total;
end $$;
revoke all on function public.pay_payroll_sgk_month(date, int, date) from public, anon;
grant execute on function public.pay_payroll_sgk_month(date, int, date) to authenticated;
