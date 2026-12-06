-- Gider list returns the gider number (legacy_id) shown in the ID column.
drop function if exists expenses_search_range(date, date, int, int, int, text);
create or replace function expenses_search_range(
  p_from date, p_to date, p_entity int default null, p_type int default null,
  p_account int default null, p_q text default null)
returns table (
  id int, expense_date date, type_id int, type text, category_id int, category text,
  account_id int, account text, entity_id int, entity text, currency char(3), fx_rate numeric,
  amount numeric, amount_try numeric, team_member_id int, team_member text, notes text, is_legacy boolean, legacy_id int
)
language sql stable security invoker as $$
  select e.id, e.expense_date, t.id, t.name, k.id, k.name,
         e.account_id, a.name, e.entity_id, en.name, e.currency, e.fx_rate,
         e.amount, round(e.amount * e.fx_rate, 2), e.team_member_id, m.full_name, e.notes, e.is_legacy, e.legacy_id
  from expenses e
  join lookups k on k.id = e.category_id
  join lookups t on t.id = k.parent_id
  join entities en on en.id = e.entity_id
  left join accounts a on a.id = e.account_id
  left join team_members m on m.id = e.team_member_id
  where (p_from is null or e.expense_date >= p_from)
    and (p_to is null or e.expense_date <= p_to)
    and (p_entity is null or e.entity_id = p_entity)
    and (p_type is null or t.id = p_type)
    and (p_account is null or e.account_id = p_account)
    and (p_q is null or e.notes ilike '%' || p_q || '%' or k.name ilike '%' || p_q || '%'
         or m.full_name ilike '%' || p_q || '%')
  order by e.expense_date desc, e.id desc
$$;
