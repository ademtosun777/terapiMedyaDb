create or replace view account_movements with (security_invoker = true) as
with m as (
  select p.account_id, p.payment_date as day, 'payment'::text as kind, p.id as ref_id,
         c.name as description, p.notes, p.amount as amount_in, 0::numeric as amount_out, p.currency
  from payments p join companies c on c.id = p.company_id
  where p.account_id is not null
  union all
  select e.account_id, e.expense_date, 'expense', e.id,
         t.name || ' / ' || k.name, e.notes, 0, e.amount, e.currency
  from expenses e join lookups k on k.id = e.category_id join lookups t on t.id = k.parent_id
  where e.account_id is not null
  union all
  select x.from_account, x.transfer_date, 'transfer_out', x.id,
         case when x.from_account = x.to_account then x.from_currency || ' → ' || x.to_currency else a.name end,
         x.notes, 0, x.amount, x.from_currency
  from account_transfers x join accounts a on a.id = x.to_account
  union all
  select x.to_account, x.transfer_date, 'transfer_in', x.id,
         case when x.from_account = x.to_account then x.from_currency || ' → ' || x.to_currency else a.name end,
         x.notes, x.to_amount, 0, x.to_currency
  from account_transfers x join accounts a on a.id = x.from_account
  union all
  select mv.account_id, mv.move_date, 'move', mv.id, null, mv.notes,
         greatest(mv.amount, 0), greatest(-mv.amount, 0), mv.currency
  from account_moves mv
)
-- Only movements on or after the opening date of that account + currency count.
select m.* from m
left join account_openings o on o.account_id = m.account_id and o.currency = m.currency
where (select current_app_role()) is distinct from 'muhasebe'
  and (o.opening_date is null or m.day >= o.opening_date);

-- One row per account and currency (every currency that has an opening, a movement or
-- an expected payment), with the balance and what customers are expected to pay in.
create or replace function account_balances()
returns table (
  id int, name text, kind account_kind, currency char(3), main_currency char(3), entity_id int, entity text,
  active boolean, group_name text, bank_name text, holder text, iban text, swift text, notes text, sort_order int,
  opening_amount numeric, opening_date date, total_in numeric, total_out numeric, balance numeric,
  expected numeric, expected_overdue numeric, last_movement date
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
         coalesce(ex.amount, 0), coalesce(ex.overdue, 0), mv.last_day
  from keys k
  join accounts a on a.id = k.account_id
  join entities en on en.id = a.entity_id
  left join account_openings op on op.account_id = k.account_id and op.currency = k.currency
  left join mov mv on mv.account_id = k.account_id and mv.currency = k.currency
  left join expected ex on ex.account_id = k.account_id and ex.currency = k.currency
  where (select current_app_role()) is distinct from 'muhasebe'
  order by a.sort_order, a.id, k.currency = a.currency desc, k.currency
$$;

-- Movements of one account in one currency between two dates, with the running balance.
create or replace function account_statement(p_account int, p_currency char(3), p_from date, p_to date)
returns table (
  day date, kind text, ref_id int, description text, notes text, currency char(3),
  amount_in numeric, amount_out numeric, balance numeric
)
language sql stable security invoker as $$
  with rows as (
    select m.*, coalesce((select amount from account_openings where account_id = p_account and currency = p_currency), 0)
             + sum(m.amount_in - m.amount_out) over (order by m.day, m.kind, m.ref_id rows unbounded preceding) as running
    from account_movements m where m.account_id = p_account and m.currency = p_currency
  )
  select day, kind, ref_id, description, notes, currency, amount_in, amount_out, running
  from rows
  where (p_from is null or day >= p_from) and (p_to is null or day <= p_to)
  order by day desc, kind desc, ref_id desc
$$;

-- Keep account names available to payment and expense forms. Restrict the
-- cash management records and account mutations at the API boundary.
do $$
declare target text;
begin
  foreach target in array array['account_openings','account_moves','account_transfers','cash_counts','cash_count_lines'] loop
    execute format(
      'create policy cash_module_scope on %I as restrictive for all to authenticated
       using ((select current_app_role()) is distinct from ''muhasebe'')
       with check ((select current_app_role()) is distinct from ''muhasebe'')',
      target
    );
  end loop;
end $$;

create policy cash_module_account_insert on accounts as restrictive for insert to authenticated
  with check ((select current_app_role()) is distinct from 'muhasebe');
create policy cash_module_account_update on accounts as restrictive for update to authenticated
  using ((select current_app_role()) is distinct from 'muhasebe')
  with check ((select current_app_role()) is distinct from 'muhasebe');
create policy cash_module_account_delete on accounts as restrictive for delete to authenticated
  using ((select current_app_role()) is distinct from 'muhasebe');
