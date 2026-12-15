-- Bir ayın SGK ödemelerini toplu geri alır (gider kayıtları silinir, hesaba geri döner; arşive not düşülür).
create or replace function public.reverse_payroll_sgk_month(p_period date)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare rec record; n int := 0;
begin
  if current_app_role() is null or current_app_role() not in ('admin', 'muhasebe') then
    raise exception 'SGK ödemesi düzenleme yetkisi gerekiyor.' using errcode = '42501';
  end if;
  for rec in select pp.payroll_id, max(pp.id) latest from payroll_payments pp join payroll_records r on r.id = pp.payroll_id
    where r.period = p_period and pp.component = 'sgk' group by pp.payroll_id
  loop
    perform public.reverse_payroll_component(rec.payroll_id, 'sgk', rec.latest);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Bu ayda geri alınacak SGK ödemesi yok.'; end if;
  return n;
end $$;
revoke all on function public.reverse_payroll_sgk_month(date) from public, anon;
grant execute on function public.reverse_payroll_sgk_month(date) to authenticated;
