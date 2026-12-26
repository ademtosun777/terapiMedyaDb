-- Moving a payment or an expense to another account leaves a trace: from where, when and by whom.

create table public.movement_account_changes (
  id int generated always as identity primary key,
  payment_id int references public.payments(id) on delete cascade,
  expense_id int references public.expenses(id) on delete cascade,
  from_account int not null references public.accounts(id) on delete cascade,
  to_account int references public.accounts(id) on delete cascade,
  changed_by_name text,
  changed_at timestamptz not null default now(),
  check (num_nonnulls(payment_id, expense_id) = 1)
);
create index on public.movement_account_changes (payment_id);
create index on public.movement_account_changes (expense_id);

-- Read by whoever sees the cash module; written only by the trigger below.
alter table public.movement_account_changes enable row level security;
revoke all on public.movement_account_changes from anon, authenticated;
grant select on public.movement_account_changes to authenticated;
create policy movement_account_changes_read on public.movement_account_changes for select to authenticated
  using (coalesce((select current_app_role()) not in ('muhasebe', 'reklamci'), false));

create function public.log_account_change()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into movement_account_changes (payment_id, expense_id, from_account, to_account, changed_by_name)
  values (case when tg_table_name = 'payments' then new.id end, case when tg_table_name = 'expenses' then new.id end,
          old.account_id, new.account_id,
          (select coalesce(nullif(trim(full_name), ''), email) from profiles where id = auth.uid()));
  return null;
end $$;
revoke all on function public.log_account_change() from public, anon, authenticated;
create trigger payments_log_account_change after update of account_id on public.payments
  for each row when (old.account_id is not null and new.account_id is distinct from old.account_id)
  execute function public.log_account_change();
create trigger expenses_log_account_change after update of account_id on public.expenses
  for each row when (old.account_id is not null and new.account_id is distinct from old.account_id)
  execute function public.log_account_change();
