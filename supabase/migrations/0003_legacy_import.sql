-- Changes needed to bring the Google Sheets history in without losing or inventing anything.

-- 1. VAT rate is stored per order. 2020-2023 invoices were 18%, so the rate cannot be
--    derived from the invoice type alone. New orders still get it from the invoice type.
alter table orders alter column tax_rate drop expression;
alter table orders alter column tax set expression as (round(quantity * unit_price * coalesce(tax_rate, 0) / 100, 2));
alter table orders alter column total set expression as (round(quantity * unit_price * (1 + coalesce(tax_rate, 0) / 100), 2));

create or replace function orders_default_tax_rate() returns trigger
language plpgsql as $$
begin
  if new.tax_rate is null or (tg_op = 'UPDATE' and new.invoice_type is distinct from old.invoice_type
                              and new.tax_rate is not distinct from old.tax_rate) then
    new.tax_rate := invoice_tax_rate(new.invoice_type);
  end if;
  return new;
end $$;

create trigger orders_tax_rate before insert or update on orders
  for each row execute function orders_default_tax_rate();

-- 2. The sheet reused some order IDs for different orders.
alter table orders drop constraint orders_legacy_id_key;

-- 3. Order text that differs from the customer's name (a brand or project of that customer,
--    e.g. Acar Dental Clinic -> "Turkey Smile Club").
alter table orders add column project text;

-- 4. History: the Payments sheet is incomplete before 2024, while the Paid flags on the
--    orders are right. So an imported order keeps the paid amount the sheet shows
--    (legacy_paid), and imported payments are kept for cash history but not allocated.
--    Payments entered in the app are allocated as usual, also to old unpaid orders.
alter table orders add column legacy_paid numeric(14,2) not null default 0;

alter table payments add column is_legacy boolean not null default false;
alter table payments alter column account_id drop not null;
alter table payments add constraint payments_account_required
  check (account_id is not null or is_legacy);

alter table expenses add column is_legacy boolean not null default false;
alter table expenses alter column account_id drop not null;
alter table expenses add constraint expenses_account_required
  check (account_id is not null or is_legacy);

-- entity_id stays required; for history rows without an account it is set by the import.
create or replace function set_entity_from_account() returns trigger
language plpgsql as $$
begin
  if new.account_id is not null then
    select entity_id into new.entity_id from accounts where id = new.account_id;
  end if;
  return new;
end $$;

create or replace view order_balances with (security_invoker = true) as
select o.id as order_id,
       o.company_id,
       o.currency,
       o.total,
       o.legacy_paid + coalesce(sum(pa.amount), 0)            as paid,
       o.total - o.legacy_paid - coalesce(sum(pa.amount), 0)  as remaining
from orders o
left join payment_allocations pa on pa.order_id = o.id
group by o.id;

create or replace view payment_unallocated with (security_invoker = true) as
select p.id as payment_id, p.company_id, p.currency,
       p.amount - coalesce(sum(pa.amount), 0) as unallocated
from payments p
left join payment_allocations pa on pa.payment_id = p.id
where not p.is_legacy
group by p.id;

-- 5. Several old customer numbers (CID) can point to one company after merging.
create table company_legacy_ids (
  legacy_cid int primary key,
  company_id int not null references companies(id) on delete cascade,
  legacy_name text
);
alter table company_legacy_ids enable row level security;
create policy company_legacy_ids_read on company_legacy_ids for select to authenticated
  using (current_app_role() is not null);
create policy company_legacy_ids_finance_write on company_legacy_ids for all to authenticated
  using (current_app_role() in ('admin','muhasebe'))
  with check (current_app_role() in ('admin','muhasebe'));

-- 6. Lookups: country names can be long, the capital flag is already there.
--    KKTC has no ISO code, so code stays optional.
