-- Kasalar & hesaplar, second version:
--  * an account can hold several currencies (the office safes hold TRY, EUR, GBP and USD);
--    balances are per account AND currency, opening balances too;
--  * bank details on the account (bank, holder, IBAN, SWIFT) for statements;
--  * transfers may change currency, also inside one account (exchange in the safe);
--  * manual cash moves (deposits, corrections) that are not company income or expense;
--  * which of our accounts each customer pays into (one per currency, a default for the rest),
--    and from that, how much each account is expected to receive.

-- ───────────────────────── Accounts ─────────────────────────
alter type account_kind add value if not exists 'online';   -- Wise and similar

alter table accounts add column if not exists bank_name text;
alter table accounts add column if not exists holder text;          -- hesap sahibi
alter table accounts add column if not exists iban text;
alter table accounts add column if not exists swift text;
alter table accounts add column if not exists notes text;

-- Opening balance per currency (replaces accounts.opening_balance / opening_date).
create table if not exists account_openings (
  account_id   int not null references accounts(id) on delete cascade,
  currency     char(3) not null references currencies(code),
  amount       numeric(14,2) not null default 0,
  opening_date date not null,
  primary key (account_id, currency)
);
insert into account_openings (account_id, currency, amount, opening_date)
select id, currency, opening_balance, opening_date from accounts
where opening_date is not null
on conflict do nothing;
drop trigger if exists accounts_guard_opening on accounts;
drop function if exists accounts_guard_opening();

-- ───────────────────────── Transfers ─────────────────────────
-- from_currency / to_currency (default: the account's main currency). Same account is allowed
-- when the currency changes (döviz bozdurma in the safe).
alter table account_transfers add column if not exists from_currency char(3) references currencies(code);
alter table account_transfers add column if not exists to_currency char(3) references currencies(code);
update account_transfers x set from_currency = coalesce(x.from_currency, (select currency from accounts where id = x.from_account)),
                               to_currency   = coalesce(x.to_currency,   (select currency from accounts where id = x.to_account));
alter table account_transfers alter column from_currency set not null;
alter table account_transfers alter column to_currency set not null;
alter table account_transfers drop constraint if exists account_transfers_check;
alter table account_transfers add constraint account_transfers_not_same
  check (from_account <> to_account or from_currency <> to_currency);

create or replace function account_transfers_defaults() returns trigger
language plpgsql as $$
begin
  new.from_currency := coalesce(new.from_currency, (select currency from accounts where id = new.from_account));
  new.to_currency   := coalesce(new.to_currency,   (select currency from accounts where id = new.to_account));
  if new.from_currency = new.to_currency or new.to_amount is null then
    new.to_amount := new.amount;
  end if;
  return new;
end $$;

-- ───────────────────────── Manual cash moves ─────────────────────────
-- Money in or out of an account that is not a customer payment, an expense or a transfer:
-- an owner putting money in, a counting correction, an opening top-up…  amount > 0 = in, < 0 = out.
create table if not exists account_moves (
  id         serial primary key,
  account_id int not null references accounts(id),
  move_date  date not null,
  currency   char(3) not null references currencies(code),
  amount     numeric(14,2) not null check (amount <> 0),
  notes      text not null,
  created_by uuid references profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
alter table account_moves enable row level security;
alter table account_openings enable row level security;
do $$
declare t text;
begin
  foreach t in array array['account_moves', 'account_openings'] loop
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_write', t);
    execute format('drop policy if exists %I on %I', t || '_delete', t);
    execute format($p$create policy %I on %I for select to authenticated using ((select current_app_role()) is not null)$p$, t || '_read', t);
    execute format($p$create policy %I on %I for insert to authenticated with check ((select current_app_role()) in ('admin','muhasebe'))$p$, t || '_write', t);
    execute format($p$create policy %I on %I for update to authenticated using ((select current_app_role()) in ('admin','muhasebe')) with check ((select current_app_role()) in ('admin','muhasebe'))$p$, t || '_write_u', t);
    execute format($p$create policy %I on %I for delete to authenticated using ((select current_app_role()) = 'admin')$p$, t || '_delete', t);
  end loop;
end $$;

-- ───────────────────────── Which account a customer pays into ─────────────────────────
-- currency null = the default account for any currency without its own row.
create table if not exists company_accounts (
  company_id int not null references companies(id) on delete cascade,
  account_id int not null references accounts(id),
  currency   char(3) references currencies(code),
  primary key (company_id, account_id)
);
create unique index if not exists company_accounts_one_per_currency on company_accounts (company_id, coalesce(currency, '*'));
alter table company_accounts enable row level security;
drop policy if exists company_accounts_read on company_accounts;
drop policy if exists company_accounts_write on company_accounts;
create policy company_accounts_read on company_accounts for select to authenticated using ((select current_app_role()) is not null);
create policy company_accounts_write on company_accounts for all to authenticated
  using ((select current_app_role()) in ('admin','muhasebe')) with check ((select current_app_role()) in ('admin','muhasebe'));

-- The account a customer should pay a given currency into.
create or replace function company_account_for(p_company int, p_currency char(3)) returns int
language sql stable as $$
  select account_id from company_accounts
  where company_id = p_company and (currency = p_currency or currency is null)
  order by currency is null limit 1
$$;

-- ───────────────────────── Movements and balances ─────────────────────────
drop function if exists account_statement(int, date, date);
drop function if exists account_balances();
drop view if exists account_movements;

create view account_movements with (security_invoker = true) as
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
where o.opening_date is null or m.day >= o.opening_date;

-- One row per account and currency (every currency that has an opening, a movement or
-- an expected payment), with the balance and what customers are expected to pay in.
create function account_balances()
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
  order by a.sort_order, a.id, k.currency = a.currency desc, k.currency
$$;

-- Movements of one account in one currency between two dates, with the running balance.
create function account_statement(p_account int, p_currency char(3), p_from date, p_to date)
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

alter table accounts drop column if exists opening_balance;
alter table accounts drop column if exists opening_date;
