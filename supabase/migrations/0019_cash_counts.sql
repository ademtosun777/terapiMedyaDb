-- Kasa sayımı: how many of each banknote are in a safe, per currency, kept as a dated history.
-- Each count stores the system balance at that moment, so the difference is visible later too.

create table if not exists cash_counts (
  id             serial primary key,
  account_id     int not null references accounts(id),
  currency       char(3) not null references currencies(code),
  counted_on     date not null,
  total          numeric(14,2) not null default 0,   -- sum of the lines
  system_balance numeric(14,2),                      -- account balance when counted
  notes          text,
  created_by     uuid references profiles(id) default auth.uid(),
  created_at     timestamptz not null default now()
);

create table if not exists cash_count_lines (
  count_id     int not null references cash_counts(id) on delete cascade,
  denomination numeric(10,2) not null check (denomination > 0),
  pieces       int not null check (pieces >= 0),
  primary key (count_id, denomination)
);

alter table cash_counts enable row level security;
alter table cash_count_lines enable row level security;
do $$
declare t text;
begin
  foreach t in array array['cash_counts', 'cash_count_lines'] loop
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_write', t);
    execute format('drop policy if exists %I on %I', t || '_delete', t);
    execute format($p$create policy %I on %I for select to authenticated using ((select current_app_role()) is not null)$p$, t || '_read', t);
    execute format($p$create policy %I on %I for insert to authenticated with check ((select current_app_role()) in ('admin','muhasebe'))$p$, t || '_write', t);
    execute format($p$create policy %I on %I for delete to authenticated using ((select current_app_role()) = 'admin')$p$, t || '_delete', t);
  end loop;
end $$;

-- Saves one count in one go. p_lines = [{"denomination": 200, "pieces": 231}, ...]
create or replace function save_cash_count(p_account int, p_currency char(3), p_date date, p_lines jsonb, p_notes text default null)
returns int
language plpgsql security invoker as $$
declare v_id int; v_total numeric; v_system numeric;
begin
  select coalesce(sum((l->>'denomination')::numeric * (l->>'pieces')::int), 0) into v_total
  from jsonb_array_elements(p_lines) l where coalesce((l->>'pieces')::int, 0) > 0;
  select balance into v_system from account_balances() where id = p_account and currency = p_currency;
  insert into cash_counts (account_id, currency, counted_on, total, system_balance, notes)
  values (p_account, p_currency, p_date, v_total, coalesce(v_system, 0), nullif(btrim(p_notes), ''))
  returning id into v_id;
  insert into cash_count_lines (count_id, denomination, pieces)
  select v_id, (l->>'denomination')::numeric, (l->>'pieces')::int
  from jsonb_array_elements(p_lines) l where coalesce((l->>'pieces')::int, 0) > 0;
  return v_id;
end $$;
