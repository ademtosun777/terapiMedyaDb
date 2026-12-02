-- Expenses entered and edited in the app (Giderler screen).

-- Who entered it, and the TRY rate of the day for foreign currency.
create or replace function expenses_defaults() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  if new.currency <> 'TRY' and coalesce(new.fx_rate, 1) = 1 then
    new.fx_rate := fx_rate_for(new.currency, new.expense_date);
  end if;
  return new;
end $$;

drop trigger if exists expenses_defaults on expenses;
create trigger expenses_defaults before insert or update of currency, expense_date on expenses
  for each row execute function expenses_defaults();

-- The account trigger only ran on insert or when the account changed; legacy rows have no
-- account, so entity stays as imported. Nothing to change there.

-- Only expense categories can be chosen (not a type or a city).
create or replace function expenses_check_category() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from lookups where id = new.category_id and type = 'expense_category') then
    raise exception 'Gider kalemi geçersiz';
  end if;
  if new.amount <= 0 then
    raise exception 'Gider tutarı sıfırdan büyük olmalı';
  end if;
  return new;
end $$;

drop trigger if exists expenses_check_category on expenses;
create trigger expenses_check_category before insert or update of category_id, amount on expenses
  for each row execute function expenses_check_category();

-- Deleting is for admins only, like orders.
drop policy if exists expenses_finance_write on expenses;
create policy expenses_finance_insert on expenses for insert to authenticated
  with check (current_app_role() in ('admin', 'muhasebe'));
create policy expenses_finance_update on expenses for update to authenticated
  using (current_app_role() in ('admin', 'muhasebe'))
  with check (current_app_role() in ('admin', 'muhasebe'));
create policy expenses_admin_delete on expenses for delete to authenticated
  using (current_app_role() = 'admin');

-- Giderler list for a month, with optional filters.
create or replace function expenses_search(
  p_month date, p_entity int default null, p_type int default null,
  p_account int default null, p_q text default null)
returns table (
  id int, expense_date date, type_id int, type text, category_id int, category text,
  account_id int, account text, entity_id int, entity text, currency char(3), fx_rate numeric,
  amount numeric, amount_try numeric, team_member_id int, team_member text, notes text, is_legacy boolean
)
language sql stable security invoker as $$
  select e.id, e.expense_date, t.id, t.name, k.id, k.name,
         e.account_id, a.name, e.entity_id, en.name, e.currency, e.fx_rate,
         e.amount, round(e.amount * e.fx_rate, 2), e.team_member_id, m.full_name, e.notes, e.is_legacy
  from expenses e
  join lookups k on k.id = e.category_id
  join lookups t on t.id = k.parent_id
  join entities en on en.id = e.entity_id
  left join accounts a on a.id = e.account_id
  left join team_members m on m.id = e.team_member_id
  where e.expense_date >= p_month and e.expense_date < (p_month + interval '1 month')::date
    and (p_entity is null or e.entity_id = p_entity)
    and (p_type is null or t.id = p_type)
    and (p_account is null or e.account_id = p_account)
    and (p_q is null or e.notes ilike '%' || p_q || '%' or k.name ilike '%' || p_q || '%'
         or m.full_name ilike '%' || p_q || '%')
  order by e.expense_date desc, e.id desc
$$;
