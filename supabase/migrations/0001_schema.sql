-- Terapi App 2026 — initial schema (DRAFT, not applied yet)
-- See docs/TASARIM.md for the business rules behind these tables.

-- ───────────────────────── Lookups (one table, like Bondlio / SMT) ─────────────────────────
-- Every simple list lives here, told apart by `type`. Children point to their parent:
--   country                         (code = ISO2)
--   city              -> country    (is_capital marks the capital)
--   sector
--   department
--   expense_type
--   expense_category  -> expense_type
create table lookups (
  id          serial primary key,
  type        text not null check (type in ('country','city','sector','department',
                                            'expense_type','expense_category')),
  parent_id   int references lookups(id) on delete restrict,
  name        text not null,              -- Turkish name, shown in the app
  name_en     text,
  code        text,                       -- ISO2 for countries
  is_capital  boolean not null default false,
  sort_order  int not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index lookups_type_name_parent_uq on lookups (type, name, coalesce(parent_id, 0));
create index lookups_type_idx   on lookups (type, sort_order);
create index lookups_parent_idx on lookups (parent_id);

-- A city must sit under a country, an expense category under an expense type.
create or replace function lookups_check_parent() returns trigger
language plpgsql as $$
declare v_parent_type text;
begin
  select type into v_parent_type from lookups where id = new.parent_id;
  if new.type = 'city' and v_parent_type is distinct from 'country' then
    raise exception 'A city must belong to a country';
  elsif new.type = 'expense_category' and v_parent_type is distinct from 'expense_type' then
    raise exception 'An expense category must belong to an expense type';
  elsif new.type not in ('city','expense_category') and new.parent_id is not null then
    raise exception 'Lookup type % has no parent', new.type;
  end if;
  return new;
end $$;

create trigger lookups_parent_check before insert or update on lookups
  for each row execute function lookups_check_parent();

-- ───────────────────────── Roles & people ─────────────────────────
create type app_role as enum ('admin', 'muhasebe', 'reklamci', 'user');

create table team_members (
  id            serial primary key,
  legacy_id     int unique,               -- TerapiTeam.id
  full_name     text not null,
  firm          text,
  phone         text,
  email         text,
  address       text,
  department_id int references lookups(id),   -- type 'department'
  start_date    date,
  end_date      date,
  active        boolean not null default true,
  notes         text
);

-- One row per login. Linked to Supabase auth.users.
create table profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  role           app_role not null default 'user',
  team_member_id int references team_members(id),
  created_at     timestamptz not null default now()
);

-- ───────────────────────── Currencies, FX, services ─────────────────────────
-- Kept as own tables: currency code is the key used everywhere, services carry pricing rules.
create table currencies (
  code   char(3) primary key,   -- TRY, USD, EUR, GBP, AED, CAD, AUD, CHF
  symbol text not null
);

-- Daily rate: 1 unit of currency = rate_try TRY
create table exchange_rates (
  rate_date date not null,
  currency  char(3) not null references currencies(code),
  rate_try  numeric(14,6) not null,
  primary key (rate_date, currency)
);

create type service_kind as enum ('fixed', 'ads');

create table services (
  id               serial primary key,
  name             text not null unique,      -- e.g. 'Reklam Ynt - SM', 'SEO Çalışması EN'
  kind             service_kind not null default 'fixed',
  default_tax_rate numeric(5,2),
  active           boolean not null default true
);

-- ───────────────────────── Customers ─────────────────────────
create table companies (
  id         serial primary key,
  legacy_cid int unique,                 -- Customers.ID / CID in the sheets
  name       text not null,
  sector_id  int references lookups(id),   -- type 'sector'
  country_id int references lookups(id),   -- type 'country'
  city_id    int references lookups(id),   -- type 'city', under country_id
  since      date,
  website    text,
  notes      text,                       -- referral source etc.
  active     boolean not null default true
);

create table contacts (
  id        serial primary key,
  full_name text not null,
  phone     text,
  email     text,
  notes     text
);

create table company_contacts (
  company_id int references companies(id) on delete cascade,
  contact_id int references contacts(id) on delete cascade,
  is_primary boolean not null default false,
  primary key (company_id, contact_id)
);

-- ───────────────────────── Legal entities & money accounts ─────────────────────────
-- Terapi Medya (TR) and Terapi Media Global (Dubai) are reported separately and together.
create table entities (
  id         serial primary key,
  name       text not null unique,
  country_id int references lookups(id),   -- type 'country'
  currency   char(3) not null references currencies(code)   -- reporting currency
);

create type account_kind as enum ('cash', 'bank', 'personal');

create table accounts (
  id        serial primary key,
  name      text not null unique,   -- Terapi-Cash, Terapi-INGBank, ...
  entity_id int not null references entities(id),
  kind      account_kind not null,
  currency  char(3) not null references currencies(code),
  active    boolean not null default true
);

-- Invoice type decides the VAT rate:
--   faturali   = normal invoice, 20%
--   tevkifatli = invoice with withholding, 14% collected
--   faturasiz  = cash, no invoice, 0%
create type invoice_type as enum ('faturali', 'tevkifatli', 'faturasiz');

create or replace function invoice_tax_rate(p invoice_type) returns numeric
language sql immutable as $$
  select case p when 'faturali' then 20 when 'tevkifatli' then 14 else 0 end::numeric
$$;

-- ───────────────────────── Subscriptions & ad spend ─────────────────────────
create type ads_pricing as enum ('commission', 'fixed_fee');
create type subscription_status as enum ('active', 'paused', 'ended');

create table subscriptions (
  id             serial primary key,
  company_id     int not null references companies(id),
  service_id     int not null references services(id),
  currency       char(3) not null references currencies(code),
  entity_id      int not null references entities(id),   -- which company bills it
  unit_price     numeric(14,2),             -- fixed services, or fixed ad fee
  invoice_type   invoice_type not null default 'faturali',
  cost           numeric(14,2) not null default 0,   -- outsourcing cost per month
  responsible_id int references team_members(id),
  -- ads only
  ads_pricing    ads_pricing,
  ratio          numeric(6,4),              -- 0.10 = %10
  min_fee        numeric(14,2),             -- BasePrice
  start_date     date not null,
  end_date       date,
  status         subscription_status not null default 'active',
  notes          text
);

create table ad_spends (
  id              serial primary key,
  subscription_id int not null references subscriptions(id),
  period          date not null check (extract(day from period) = 1),  -- first day of month
  spend           numeric(14,2) not null default 0,
  spend_currency  char(3) not null references currencies(code),
  calculated_fee  numeric(14,2),           -- filled by calc function
  override_fee    numeric(14,2),           -- manual exception (e.g. Idea Dental 750)
  override_reason text,
  entered_by      uuid references profiles(id),
  entered_at      timestamptz not null default now(),
  locked          boolean not null default false,   -- true once billed
  notes           text,
  unique (subscription_id, period)
);

-- Commission rule extracted from AdsCalcAuto:
--   fixed_fee            -> unit_price (even when spend = 0)
--   spend = 0            -> 0
--   otherwise            -> max(spend * ratio, min_fee)
create or replace function calc_ad_fee(p_pricing ads_pricing, p_spend numeric,
                                       p_ratio numeric, p_min_fee numeric, p_fixed numeric)
returns numeric language sql immutable as $$
  select case
    when p_pricing = 'fixed_fee' then coalesce(p_fixed, 0)
    when coalesce(p_spend, 0) = 0 or coalesce(p_ratio, 0) = 0 then 0
    else round(greatest(p_spend * p_ratio, coalesce(p_min_fee, 0)), 2)
  end
$$;

-- ───────────────────────── Billing runs & orders ─────────────────────────
create table billing_runs (
  id         serial primary key,
  period     date not null check (extract(day from period) = 1),
  run_by     uuid references profiles(id),
  run_at     timestamptz not null default now(),
  line_count int not null default 0,
  notes      text
);

create table orders (
  id              serial primary key,
  legacy_id       int unique,                     -- Orders.ID
  entity_id       int not null references entities(id),
  company_id      int not null references companies(id),
  service_id      int not null references services(id),
  subscription_id int references subscriptions(id),
  billing_run_id  int references billing_runs(id),
  ad_spend_id     int references ad_spends(id),
  period          date,                           -- billing month (first day)
  order_date      date not null,
  due_date        date,
  completed_date  date,
  currency        char(3) not null references currencies(code),
  fx_rate         numeric(14,6) not null default 1,   -- TRY per unit on order_date
  cost            numeric(14,2) not null default 0,
  quantity        numeric(10,2) not null default 1,
  unit_price      numeric(14,2) not null,
  subtotal        numeric(14,2) generated always as (round(quantity * unit_price, 2)) stored,
  invoice_type    invoice_type not null default 'faturali',
  tax_rate        numeric(5,2) generated always as (invoice_tax_rate(invoice_type)) stored,
  tax             numeric(14,2) generated always as (round(quantity * unit_price * invoice_tax_rate(invoice_type) / 100, 2)) stored,
  total           numeric(14,2) generated always as (round(quantity * unit_price * (1 + invoice_tax_rate(invoice_type) / 100), 2)) stored,
  due_date_effective date generated always as (coalesce(due_date, order_date)) stored,
  responsible_id  int references team_members(id),
  done            boolean not null default true,
  notes           text,
  created_at      timestamptz not null default now()
);

-- A subscription can be billed only once per month, however many times the button is pressed.
create unique index orders_one_per_subscription_period
  on orders (subscription_id, period) where subscription_id is not null;

-- Orders that are planned but not yet real (the "Planned" sheet)
create table planned_orders (like orders including defaults);

-- ───────────────────────── Payments ─────────────────────────
create table payments (
  id           serial primary key,
  legacy_id    int unique,                -- Payments.ID
  company_id   int not null references companies(id),
  account_id   int not null references accounts(id),
  entity_id    int not null references entities(id),   -- filled from account by trigger
  auto_allocate boolean not null default true,         -- false = allocate by hand
  payment_date date not null,
  currency     char(3) not null references currencies(code),
  fx_rate      numeric(14,6) not null default 1,
  amount       numeric(14,2) not null check (amount > 0),
  notes        text,
  created_by   uuid references profiles(id),
  created_at   timestamptz not null default now()
);

create table payment_allocations (
  payment_id int not null references payments(id) on delete cascade,
  order_id   int not null references orders(id) on delete cascade,
  amount     numeric(14,2) not null check (amount > 0),
  is_manual  boolean not null default false,
  primary key (payment_id, order_id)
);

-- Payment and expense take their entity from the chosen account.
create or replace function set_entity_from_account() returns trigger
language plpgsql as $$
begin
  if new.account_id is not null then
    select entity_id into new.entity_id from accounts where id = new.account_id;
  end if;
  return new;
end $$;

create trigger payments_entity before insert or update of account_id on payments
  for each row execute function set_entity_from_account();

-- ───────────────────────── Expenses ─────────────────────────
-- Expense types (Personel Giderleri, ...) and categories (Maaş, Kira, ...) are in lookups.
create table expenses (
  id           serial primary key,
  legacy_id    int,                     -- not unique: the sheet has duplicate IDs
  category_id  int not null references lookups(id),   -- type 'expense_category'
  account_id   int not null references accounts(id),
  entity_id    int not null references entities(id),   -- filled from account by trigger
  expense_date date not null,
  currency     char(3) not null references currencies(code),
  fx_rate      numeric(14,6) not null default 1,
  amount       numeric(14,2) not null,
  team_member_id int references team_members(id),   -- optional, for salaries
  notes        text,
  created_by   uuid references profiles(id),
  created_at   timestamptz not null default now()
);

create trigger expenses_entity before insert or update of account_id on expenses
  for each row execute function set_entity_from_account();

-- ───────────────────────── Views ─────────────────────────
create view order_balances as
select o.id as order_id,
       o.company_id,
       o.currency,
       o.total,
       coalesce(sum(pa.amount), 0)            as paid,
       o.total - coalesce(sum(pa.amount), 0)  as remaining
from orders o
left join payment_allocations pa on pa.order_id = o.id
group by o.id;

-- Part of a payment not yet allocated to any order = customer advance.
create view payment_unallocated as
select p.id as payment_id, p.company_id, p.currency,
       p.amount - coalesce(sum(pa.amount), 0) as unallocated
from payments p
left join payment_allocations pa on pa.payment_id = p.id
group by p.id;

create view company_balances as
select b.company_id, b.currency,
       sum(b.total)     as billed,
       sum(b.paid)      as paid,
       sum(b.remaining) as remaining,
       coalesce((select sum(u.unallocated) from payment_unallocated u
                 where u.company_id = b.company_id and u.currency = b.currency), 0) as advance
from order_balances b
group by b.company_id, b.currency;

-- ───────────────────────── Payment allocation ─────────────────────────
-- Allocates what is left of a payment to the company's open orders in the same
-- currency, oldest due date first. Manual allocations are kept as they are.
create or replace function allocate_payment(p_payment_id int) returns numeric
language plpgsql as $$
declare
  v_pay  payments%rowtype;
  v_left numeric;
  v_ord  record;
  v_amt  numeric;
begin
  select * into v_pay from payments where id = p_payment_id for update;
  select unallocated into v_left from payment_unallocated where payment_id = p_payment_id;

  for v_ord in
    select o.id, b.remaining
    from orders o join order_balances b on b.order_id = o.id
    where o.company_id = v_pay.company_id
      and o.currency   = v_pay.currency
      and b.remaining  > 0
    order by o.due_date_effective, o.id
  loop
    exit when v_left <= 0;
    v_amt := least(v_left, v_ord.remaining);
    insert into payment_allocations (payment_id, order_id, amount)
    values (p_payment_id, v_ord.id, v_amt)
    on conflict (payment_id, order_id)
      do update set amount = payment_allocations.amount + excluded.amount;
    v_left := v_left - v_amt;
  end loop;

  return v_left;   -- what remains as advance
end $$;

-- Removes the automatic allocations of a payment (manual ones stay) and re-runs it.
create or replace function reallocate_payment(p_payment_id int) returns numeric
language plpgsql as $$
begin
  delete from payment_allocations where payment_id = p_payment_id and not is_manual;
  return allocate_payment(p_payment_id);
end $$;

-- New payments are allocated automatically unless auto_allocate = false.
create or replace function payments_after_insert() returns trigger
language plpgsql as $$
begin
  if new.auto_allocate then
    perform allocate_payment(new.id);
  end if;
  return null;
end $$;

create trigger payments_auto_allocate after insert on payments
  for each row execute function payments_after_insert();

-- "Avansı dağıt": allocate every advance of a company to its open orders.
create or replace function allocate_company_advances(p_company_id int) returns void
language plpgsql as $$
declare r record;
begin
  for r in select payment_id from payment_unallocated
           where company_id = p_company_id and unallocated > 0
           order by payment_id
  loop
    perform allocate_payment(r.payment_id);
  end loop;
end $$;

-- ───────────────────────── Row level security (outline) ─────────────────────────
create or replace function current_app_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid()
$$;

create or replace function current_team_member() returns int
language sql stable security definer set search_path = public as $$
  select team_member_id from profiles where id = auth.uid()
$$;

alter table ad_spends enable row level security;

-- admin & muhasebe: full access
create policy ad_spends_finance on ad_spends for all
  using (current_app_role() in ('admin', 'muhasebe'))
  with check (current_app_role() in ('admin', 'muhasebe'));

-- reklamcı: only their own subscriptions, only while unlocked
create policy ad_spends_reklamci_select on ad_spends for select
  using (current_app_role() = 'reklamci'
         and exists (select 1 from subscriptions s
                     where s.id = subscription_id and s.responsible_id = current_team_member()));

create policy ad_spends_reklamci_write on ad_spends for insert
  with check (current_app_role() = 'reklamci' and not locked
              and exists (select 1 from subscriptions s
                          where s.id = subscription_id and s.responsible_id = current_team_member()));

create policy ad_spends_reklamci_update on ad_spends for update
  using (current_app_role() = 'reklamci' and not locked
         and exists (select 1 from subscriptions s
                     where s.id = subscription_id and s.responsible_id = current_team_member()))
  with check (not locked);

-- The remaining tables get the same pattern: admin/muhasebe = full access,
-- reklamci = own companies via subscriptions.responsible_id,
-- user = read-only (select only, no insert/update/delete) for now.
-- They are added together with the app screens.

-- ───────────────────────── Seed: accounts ─────────────────────────
insert into currencies (code, symbol) values
  ('TRY','₺'), ('USD','$'), ('EUR','€'), ('GBP','£'), ('AED','د.إ'),
  ('CAD','$'), ('AUD','$'), ('CHF','Fr');

-- country_id is filled once countries are seeded.
insert into entities (name, currency) values
  ('Terapi Medya',        'TRY'),
  ('Terapi Media Global', 'AED');

insert into accounts (name, entity_id, kind, currency)
select a.name, e.id, a.kind::account_kind, a.currency
from (values
  ('Terapi-Cash',      'Terapi Medya',        'cash',     'TRY'),
  ('Terapi-INGBank',   'Terapi Medya',        'bank',     'TRY'),
  ('Terapi-YapıKredi', 'Terapi Medya',        'bank',     'TRY'),
  ('Terapi-QNB',       'Terapi Medya',        'bank',     'TRY'),
  ('Terapi-Dubai',     'Terapi Media Global', 'bank',     'AED'),
  ('Adem-Personal',    'Terapi Medya',        'personal', 'TRY'),
  ('Tolga-Personal',   'Terapi Medya',        'personal', 'TRY')
) as a(name, entity, kind, currency)
join entities e on e.name = a.entity;
