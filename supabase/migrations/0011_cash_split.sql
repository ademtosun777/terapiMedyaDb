-- Terapi-Cash is split into two cash boxes, Terapi-Ankara and Terapi-Antalya.
-- "Terapi Cash" stays as a group: the Hesaplar screen shows its total.
-- Terapi-Cash had no payments, expenses or transfers yet, so it is simply renamed.

alter table accounts add column if not exists group_name text;
alter table accounts add column if not exists sort_order int not null default 0;

update accounts set name = 'Terapi-Ankara', group_name = 'Terapi Cash' where name = 'Terapi-Cash';

insert into accounts (name, entity_id, kind, currency, group_name)
select 'Terapi-Antalya', e.id, 'cash', 'TRY', 'Terapi Cash'
from entities e where e.name = 'Terapi Medya'
on conflict (name) do nothing;

update accounts set sort_order = case name
  when 'Terapi-Ankara' then 10 when 'Terapi-Antalya' then 11
  when 'Terapi-INGBank' then 20 when 'Terapi-YapıKredi' then 21 when 'Terapi-QNB' then 22
  when 'Terapi-Dubai' then 30 when 'Adem-Personal' then 40 when 'Tolga-Personal' then 41
  else 99 end;

-- Same as 0010, plus group_name and sort order.
drop function if exists account_balances();
create function account_balances()
returns table (
  id int, name text, kind account_kind, currency char(3), entity_id int, entity text, active boolean,
  group_name text, opening_balance numeric, opening_date date, total_in numeric, total_out numeric,
  balance numeric, other_currency_count int, last_movement date
)
language sql stable security invoker as $$
  select a.id, a.name, a.kind, a.currency, a.entity_id, en.name, a.active, a.group_name,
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
  order by a.sort_order, a.id
$$;
