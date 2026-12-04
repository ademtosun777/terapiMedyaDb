alter table public.accounts add column bank_address text, add column transfer_method text;

drop function public.account_balances();
create or replace function account_balances()
returns table (
  id int, name text, kind account_kind, currency char(3), main_currency char(3), entity_id int, entity text,
  active boolean, group_name text, bank_name text, holder text, iban text, swift text, notes text, sort_order int,
  opening_amount numeric, opening_date date, total_in numeric, total_out numeric, balance numeric,
  expected numeric, expected_overdue numeric, last_movement date, bank_address text, transfer_method text
)
language sql stable security invoker as $$
  with expected as (
    select company_account_for(o.company_id, o.currency) as account_id, o.currency,
           sum(b.remaining) as amount,
           sum(b.remaining) filter (where o.due_date_effective < current_date) as overdue
    from orders o join order_balances b on b.order_id = o.id
    where b.remaining > 0.05
    group by 1, 2
  ),
  keys as (
    select account_id, currency from account_openings
    union select account_id, currency from account_movements
    union select account_id, currency from expected where account_id is not null
    union select id, currency from accounts
  ),
  mov as (
    select account_id, currency, sum(amount_in) i, sum(amount_out) o, max(day) last_day
    from account_movements group by 1, 2
  )
  select a.id, a.name, a.kind, k.currency, a.currency, a.entity_id, en.name, a.active, a.group_name,
         a.bank_name, a.holder, a.iban, a.swift, a.notes, a.sort_order,
         coalesce(op.amount, 0), op.opening_date, coalesce(mv.i, 0), coalesce(mv.o, 0),
         coalesce(op.amount, 0) + coalesce(mv.i, 0) - coalesce(mv.o, 0),
         coalesce(ex.amount, 0), coalesce(ex.overdue, 0), mv.last_day, a.bank_address, a.transfer_method
  from keys k
  join accounts a on a.id = k.account_id
  join entities en on en.id = a.entity_id
  left join account_openings op on op.account_id = k.account_id and op.currency = k.currency
  left join mov mv on mv.account_id = k.account_id and mv.currency = k.currency
  left join expected ex on ex.account_id = k.account_id and ex.currency = k.currency
  where (select current_app_role()) is distinct from 'muhasebe'
  order by a.sort_order, a.id, k.currency = a.currency desc, k.currency
$$;

drop function public.company_pay_accounts(int);
-- The accounts a customer pays into, with the bank details shown on the borç kartı.
-- currency null = the default account (for any currency without its own row).
create or replace function company_pay_accounts(p_company int)
returns table (
  account_id int, name text, kind account_kind, currency char(3), main_currency char(3),
  holder text, bank_name text, iban text, swift text, entity text, bank_address text, transfer_method text
)
language sql stable security invoker as $$
  select a.id, a.name, a.kind, ca.currency, a.currency, a.holder, a.bank_name, a.iban, a.swift, e.name, a.bank_address, a.transfer_method
  from company_accounts ca
  join accounts a on a.id = ca.account_id
  join entities e on e.id = a.entity_id
  where ca.company_id = p_company
  order by ca.currency is null, ca.currency, a.sort_order
$$;
