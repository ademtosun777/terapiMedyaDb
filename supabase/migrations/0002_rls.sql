-- Row level security for every table.
-- Without RLS, anyone holding the public (publishable) key could read and write these tables.
--
-- Rules for now:
--   admin, muhasebe  -> read and write everything
--   reklamci, user   -> read only (reklamci writes ad_spends through its own policies in 0001)
--   not logged in    -> nothing
-- These are narrowed table by table as the app screens are built.

-- Views run with the permissions of the person querying, so RLS applies to them too.
alter view order_balances      set (security_invoker = true);
alter view company_balances    set (security_invoker = true);
alter view payment_unallocated set (security_invoker = true);

do $$
declare t text;
begin
  foreach t in array array[
    'lookups','team_members','currencies',
    'exchange_rates','services','companies','contacts','company_contacts',
    'entities','accounts','subscriptions','billing_runs','orders','planned_orders',
    'payments','payment_allocations','expenses'
  ] loop
    execute format('alter table %I enable row level security', t);

    execute format($p$create policy %I on %I for select to authenticated
                     using (current_app_role() is not null)$p$, t || '_read', t);

    execute format($p$create policy %I on %I for all to authenticated
                     using (current_app_role() in ('admin','muhasebe'))
                     with check (current_app_role() in ('admin','muhasebe'))$p$, t || '_finance_write', t);
  end loop;
end $$;

-- profiles: everyone sees their own row, admin sees and manages all.
alter table profiles enable row level security;

create policy profiles_self_read on profiles for select to authenticated
  using (id = auth.uid() or current_app_role() = 'admin');

create policy profiles_admin_write on profiles for all to authenticated
  using (current_app_role() = 'admin')
  with check (current_app_role() = 'admin');
