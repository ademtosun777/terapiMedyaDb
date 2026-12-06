-- One order number for every order, shown everywhere (sipariş no).
-- orders.legacy_id has been the order number since the Sheets import. Fixes:
--  * 15 numbers were used twice in the sheet (copied rows): the first order (lowest id) keeps
--    the number, the others get new numbers after the highest one (10925);
--  * 3 orders entered in the app had no number (the statement fell back to the row id, which
--    collided with old numbers): they get the next numbers too;
--  * from now on each new order takes the next number automatically, and numbers are unique.

create sequence if not exists order_no_seq;
select setval('order_no_seq', (select max(legacy_id) from orders));

update orders o set legacy_id = nextval('order_no_seq')
from (
  select id from (
    select id, row_number() over (partition by legacy_id order by id) rn from orders where legacy_id is not null
  ) x where rn > 1
  union all
  select id from orders where legacy_id is null
  order by id
) d
where o.id = d.id;

alter table orders alter column legacy_id set default nextval('order_no_seq');
alter sequence order_no_seq owned by orders.legacy_id;
alter table orders alter column legacy_id set not null;
create unique index if not exists orders_order_no_uq on orders (legacy_id);
comment on column orders.legacy_id is 'Sipariş no: shown to customers; Sheets numbers kept, new orders continue from the sequence.';

grant usage, select on sequence order_no_seq to authenticated;
