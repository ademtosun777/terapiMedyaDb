-- Tahsilat and gider numbers, like sipariş numbers (0024): legacy_id is the ID shown in the
-- first column. Duplicates (2 expenses) and rows without a number get the next numbers;
-- new rows number themselves and numbers are unique.
create sequence if not exists payment_no_seq;
select setval('payment_no_seq', (select max(legacy_id) from payments));
alter table payments disable trigger user;
update payments p set legacy_id = nextval('payment_no_seq')
from (select id from (select id, row_number() over (partition by legacy_id order by id) rn from payments where legacy_id is not null) x where rn > 1
      union all select id from payments where legacy_id is null order by id) d
where p.id = d.id;
alter table payments enable trigger user;
alter table payments alter column legacy_id set default nextval('payment_no_seq');
alter sequence payment_no_seq owned by payments.legacy_id;
alter table payments alter column legacy_id set not null;
create unique index if not exists payments_no_uq on payments (legacy_id);

create sequence if not exists expense_no_seq;
select setval('expense_no_seq', (select max(legacy_id) from expenses));
alter table expenses disable trigger user;
update expenses e set legacy_id = nextval('expense_no_seq')
from (select id from (select id, row_number() over (partition by legacy_id order by id) rn from expenses where legacy_id is not null) x where rn > 1
      union all select id from expenses where legacy_id is null order by id) d
where e.id = d.id;
alter table expenses enable trigger user;
alter table expenses alter column legacy_id set default nextval('expense_no_seq');
alter sequence expense_no_seq owned by expenses.legacy_id;
alter table expenses alter column legacy_id set not null;
create unique index if not exists expenses_no_uq on expenses (legacy_id);

grant usage, select on sequence payment_no_seq, expense_no_seq to authenticated;
