-- Hesaplar: balance and movements of each cash / bank / personal account.
--
-- The Sheets history has no accounts on payments and expenses, so a balance starts from an
-- opening balance on an opening date; only movements on or after that date count.

alter table accounts add column if not exists opening_balance numeric(14,2) not null default 0;
alter table accounts add column if not exists opening_date date;

-- Money moved between two accounts (virman). to_amount differs from amount when the
-- currencies differ (e.g. TRY sent, AED received).
create table if not exists account_transfers (
  id            serial primary key,
  from_account  int not null references accounts(id),
  to_account    int not null references accounts(id),
  transfer_date date not null,
  amount        numeric(14,2) not null check (amount > 0),
  to_amount     numeric(14,2) not null check (to_amount > 0),
  notes         text,
  created_by    uuid references profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  check (from_account <> to_account)
);

alter table account_transfers enable row level security;
drop policy if exists account_transfers_read on account_transfers;
create policy account_transfers_read on account_transfers for select to authenticated
  using (current_app_role() is not null);
drop policy if exists account_transfers_insert on account_transfers;
create policy account_transfers_insert on account_transfers for insert to authenticated
  with check (current_app_role() in ('admin', 'muhasebe'));
drop policy if exists account_transfers_update on account_transfers;
create policy account_transfers_update on account_transfers for update to authenticated
  using (current_app_role() in ('admin', 'muhasebe')) with check (current_app_role() in ('admin', 'muhasebe'));
drop policy if exists account_transfers_delete on account_transfers;
create policy account_transfers_delete on account_transfers for delete to authenticated
  using (current_app_role() = 'admin');

-- Same currency → the received amount is the sent amount.
create or replace function account_transfers_defaults() returns trigger
language plpgsql as $$
declare v_from char(3); v_to char(3);
begin
  select currency into v_from from accounts where id = new.from_account;
  select currency into v_to from accounts where id = new.to_account;
  if v_from = v_to or new.to_amount is null then
    new.to_amount := new.amount;
  end if;
  return new;
end $$;

drop trigger if exists account_transfers_defaults on account_transfers;
create trigger account_transfers_defaults before insert or update on account_transfers
  for each row execute function account_transfers_defaults();

-- Opening balances are set by admins only (accounts write policy is admin + muhasebe).
create or replace function accounts_guard_opening() returns trigger
language plpgsql as $$
begin
  if (new.opening_balance, new.opening_date) is distinct from (old.opening_balance, old.opening_date)
     and current_app_role() is distinct from 'admin' then
    raise exception 'Açılış bakiyesini sadece admin değiştirebilir';
  end if;
  return new;
end $$;

drop trigger if exists accounts_guard_opening on accounts;
create trigger accounts_guard_opening before update on accounts
  for each row execute function accounts_guard_opening();

-- Every movement of every account, in the account's own currency.
--   payment   in   (tahsilat)
--   expense   out  (gider)
--   transfer  out from one account, in to the other
-- Only movements on or after the account's opening date count.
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
  select x.from_account, x.transfer_date, 'transfer_out', x.id, a.name, x.notes, 0, x.amount, f.currency
  from account_transfers x join accounts a on a.id = x.to_account join accounts f on f.id = x.from_account
  union all
  select x.to_account, x.transfer_date, 'transfer_in', x.id, a.name, x.notes, x.to_amount, 0, t.currency
  from account_transfers x join accounts a on a.id = x.from_account join accounts t on t.id = x.to_account
)
select m.* from m join accounts a on a.id = m.account_id
where a.opening_date is null or m.day >= a.opening_date;

-- Hesaplar cards: one row per account.
create or replace function account_balances()
returns table (
  id int, name text, kind account_kind, currency char(3), entity_id int, entity text, active boolean,
  opening_balance numeric, opening_date date, total_in numeric, total_out numeric, balance numeric,
  other_currency_count int, last_movement date
)
language sql stable security invoker as $$
  select a.id, a.name, a.kind, a.currency, a.entity_id, en.name, a.active,
         a.opening_balance, a.opening_date,
         coalesce(sum(m.amount_in) filter (where m.currency = a.currency), 0),
         coalesce(sum(m.amount_out) filter (where m.currency = a.currency), 0),
         a.opening_balance + coalesce(sum(m.amount_in - m.amount_out) filter (where m.currency = a.currency), 0),
         count(*) filter (where m.currency <> a.currency)::int,
         max(m.day)
  from accounts a
  join entities en on en.id = a.entity_id
  left join account_movements m on m.account_id = a.id
  group by a.id, en.name
  order by a.id
$$;

-- Movements of one account between two dates, with the running balance.
create or replace function account_statement(p_account int, p_from date, p_to date)
returns table (
  day date, kind text, ref_id int, description text, notes text, currency char(3),
  amount_in numeric, amount_out numeric, balance numeric
)
language sql stable security invoker as $$
  with acc as (select * from accounts where id = p_account),
  rows as (
    select m.*, (select opening_balance from acc)
             + sum(m.amount_in - m.amount_out) filter (where m.currency = (select currency from acc))
               over (order by m.day, m.kind, m.ref_id rows unbounded preceding) as running
    from account_movements m where m.account_id = p_account
  )
  select day, kind, ref_id, description, notes, currency, amount_in, amount_out, running
  from rows
  where day >= p_from and day <= p_to
  order by day desc, kind desc, ref_id desc
$$;
