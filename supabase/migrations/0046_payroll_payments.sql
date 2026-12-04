alter table public.payroll_records
  add column payment_method text check (payment_method in ('cash', 'transfer', 'mixed')),
  add column official_amount numeric(14,2) not null default 0 check (official_amount >= 0),
  add column sgk_cost numeric(14,2) not null default 0 check (sgk_cost >= 0),
  add constraint payroll_payment_plan check (payment_method is null or (
    bank_amount is not null and cash_amount is not null and bank_amount + cash_amount = amount
    and official_amount <= bank_amount
    and (insured is true or (official_amount = 0 and sgk_cost = 0))
    and (payment_method <> 'cash' or bank_amount = official_amount)
    and (payment_method <> 'transfer' or cash_amount = 0)
    and (payment_method <> 'mixed' or insured is true)
  ));

create table public.payroll_payments (
  id bigint generated always as identity primary key,
  payroll_id bigint not null references public.payroll_records(id),
  expense_id int not null unique references public.expenses(id),
  request_id uuid not null,
  component text not null check (component in ('official', 'transfer', 'cash', 'sgk')),
  credited numeric(14,2) not null check (credited > 0)
);
create index payroll_payments_by_record on public.payroll_payments(payroll_id);
create index payroll_payments_by_request on public.payroll_payments(request_id);
alter table public.payroll_payments enable row level security;
create policy payroll_payment_read on public.payroll_payments for select to authenticated
  using ((select public.current_app_role()) in ('admin', 'muhasebe'));

alter table public.expenses add column payroll_linked boolean not null default false;
create policy payroll_expense_scope on public.expenses as restrictive for select to authenticated
  using (not payroll_linked or (select public.current_app_role()) in ('admin', 'muhasebe'));

create function public.payroll_component(p public.payroll_records, component text)
returns numeric language sql immutable as $$
  select case component
    when 'official' then p.official_amount
    when 'transfer' then coalesce(p.bank_amount, 0) - p.official_amount
    when 'cash' then coalesce(p.cash_amount, 0)
    when 'sgk' then p.sgk_cost
  end
$$;

create function public.guard_paid_payroll_plan() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if exists (
    select from payroll_payments x where x.payroll_id = old.id group by x.component
    having sum(x.credited) > payroll_component(new, x.component)
        or new.payment_method is null
        or new.currency is distinct from old.currency
        or new.period is distinct from old.period
        or new.team_member_id is distinct from old.team_member_id
  ) then
    raise exception 'Ödenmiş maaş kalemleri yeni planı aşıyor veya ödeme bilgileri değişiyor.';
  end if;
  return new;
end $$;
create trigger payroll_guard_paid_plan before update on public.payroll_records
for each row execute function public.guard_paid_payroll_plan();

create or replace function public.save_payroll_month(p_period date, p_rows jsonb)
returns int language plpgsql security invoker set search_path = public, pg_temp as $$
declare item record;
declare saved int := 0;
begin
  if current_app_role() is null or current_app_role() not in ('admin', 'muhasebe') then
    raise exception 'Maaş düzenleme yetkisi gerekiyor.' using errcode = '42501';
  end if;
  if p_period is null or not isfinite(p_period) or extract(day from p_period) <> 1 then
    raise exception 'Geçerli bir maaş dönemi seçin.';
  end if;
  perform pg_advisory_xact_lock(164823, p_period - date '2000-01-01');
  for item in select * from jsonb_to_recordset(p_rows) as r(
    id bigint, team_member_id int, currency char(3), amount numeric, insured boolean,
    bank_amount numeric, cash_amount numeric, bonus_amount numeric, original jsonb,
    payment_method text, official_amount numeric, sgk_cost numeric
  ) loop
    if item.id is null then
      insert into payroll_records (
        team_member_id, employee_name, period, currency, amount, insured, bank_amount, cash_amount, bonus_amount,
        payment_method, official_amount, sgk_cost
      )
      select t.id, t.full_name, p_period, item.currency, item.amount, item.insured,
        item.bank_amount, item.cash_amount, item.bonus_amount, item.payment_method,
        coalesce(item.official_amount, 0), coalesce(item.sgk_cost, 0)
      from team_members t where t.id = item.team_member_id and not exists (
        select from payroll_records p where p.team_member_id = t.id and p.period = p_period and p.currency = item.currency
      );
    else
      update payroll_records p
      set currency = item.currency, amount = item.amount, insured = item.insured,
          bank_amount = item.bank_amount, cash_amount = item.cash_amount, bonus_amount = item.bonus_amount,
          payment_method = coalesce(item.payment_method, p.payment_method),
          official_amount = coalesce(item.official_amount, p.official_amount),
          sgk_cost = coalesce(item.sgk_cost, p.sgk_cost)
      where p.id = item.id and p.period = p_period and to_jsonb(p) = item.original;
    end if;
    if not found then
      raise exception 'Maaş kaydı değişmiş veya aynı dönem için zaten var. Listeyi yenileyip tekrar deneyin.';
    end if;
    saved := saved + 1;
  end loop;
  return saved;
end $$;

create function public.record_payroll_payment(p_payroll bigint, p_component text, p_account int, p_date date, p_lines jsonb, p_request uuid)
returns numeric language plpgsql security definer set search_path = public, pg_temp as $$
declare
  payroll payroll_records;
  account accounts;
  item record;
  category int;
  expense int;
  employee_rate numeric;
  settlement_rate numeric;
  credited numeric;
  remaining numeric;
  total numeric := 0;
  payment_note text;
begin
  if current_app_role() is null or current_app_role() not in ('admin', 'muhasebe') then
    raise exception 'Maaş ödemesi kaydetme yetkisi gerekiyor.' using errcode = '42501';
  end if;
  if p_request is null or p_date is null or not isfinite(p_date) or p_date > (now() at time zone 'Europe/Istanbul')::date
    or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 8 then
    raise exception 'Ödeme tarihi veya ödeme tutarları geçersiz.';
  end if;

  select * into payroll from payroll_records where id = p_payroll for update;
  if not found or payroll.payment_method is null then raise exception 'Önce maaş planını kaydedin.'; end if;
  select sum(pp.credited) into credited from payroll_payments pp
    where pp.payroll_id = p_payroll and pp.component = p_component and pp.request_id = p_request;
  if credited is not null then return credited; end if;
  select * into account from accounts where id = p_account and active for share;
  if not found then raise exception 'Aktif bir ödeme hesabı seçin.'; end if;
  if p_component = 'cash' then
    if account.id <> 1 or account.kind <> 'cash' then raise exception 'Elden maaş ödemesi Ankara kasasından kaydedilir.'; end if;
  elsif account.kind = 'cash' or (p_component in ('official', 'sgk') and (
    account.kind <> 'bank' or account.entity_id is distinct from (select id from entities where name = 'Terapi Medya')
  )) then
    raise exception 'Bu kalem için uygun bir banka hesabı seçin.';
  end if;

  select payroll_component(payroll, p_component) - coalesce(sum(pp.credited), 0)
    into remaining from payroll_payments pp where pp.payroll_id = p_payroll and pp.component = p_component;
  if remaining is null or remaining <= 0 then raise exception 'Bu kalemde ödenecek bakiye yok.'; end if;
  select id into strict category from lookups
    where type = 'expense_category' and name = case when p_component = 'sgk' then 'SGK Personel Vergisi' else 'Maaş' end;
  employee_rate := case when payroll.currency = 'TRY' then 1 else (
    select rate_try from exchange_rates where currency = payroll.currency and rate_date <= p_date order by rate_date desc limit 1
  ) end;
  if employee_rate is null or employee_rate <= 0 then raise exception 'Maaş para biriminin kuru bulunamadı.'; end if;
  payment_note := case p_component when 'official' then 'Resmî havale' when 'transfer' then 'Kalan havale'
    when 'cash' then 'Elden maaş' else 'SGK gideri' end;
  for item in select * from jsonb_to_recordset(p_lines) as r(currency char(3), amount numeric)
  loop
    if item.amount is null or item.amount <= 0 or item.amount > 999999999999.99
      or item.amount <> round(item.amount, 2) then raise exception 'Geçerli bir ödeme tutarı girin.'; end if;
    settlement_rate := case when item.currency = 'TRY' then 1 else (
      select rate_try from exchange_rates where currency = item.currency and rate_date <= p_date order by rate_date desc limit 1
    ) end;
    if settlement_rate is null or settlement_rate <= 0 then raise exception 'Ödeme para biriminin kuru bulunamadı.'; end if;
    credited := round(item.amount * settlement_rate / employee_rate, 2);
    total := total + credited;
    if credited <= 0 or total > remaining then raise exception 'Ödeme tutarı kalan borcu aşıyor veya çok küçük.'; end if;
    insert into expenses (category_id, account_id, entity_id, expense_date, currency, fx_rate, amount, team_member_id, notes, created_by, payroll_linked)
    values (category, account.id, account.entity_id, p_date, item.currency, settlement_rate, item.amount,
      payroll.team_member_id, payment_note || ' · ' || payroll.employee_name || ' · ' || to_char(payroll.period, 'YYYY-MM'), auth.uid(), true)
    returning id into expense;
    insert into payroll_payments(payroll_id, expense_id, component, credited, request_id)
      values(p_payroll, expense, p_component, credited, p_request);
  end loop;
  return total;
end $$;

create function public.guard_payroll_expense() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select from payroll_payments where expense_id = old.id) then
    raise exception 'Bu gider Maaşlar üzerinden kaydedildi.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger expense_guard_payroll before update or delete on public.expenses
for each row execute function public.guard_payroll_expense();

revoke all on function public.record_payroll_payment(bigint,text,int,date,jsonb,uuid) from public, anon;
grant execute on function public.record_payroll_payment(bigint,text,int,date,jsonb,uuid) to authenticated;
