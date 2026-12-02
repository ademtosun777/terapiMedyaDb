// Exercises the app's database rules as real roles inside a transaction that is always rolled back.
// Usage: node scripts/db/test-app.mjs
import pg from 'pg';
import { dbUrl } from '../import/lib.mjs';

const c = new pg.Client({ connectionString: dbUrl() });
await c.connect();
const results = [];
const check = (name, ok, detail = '') => results.push({ test: name, ok: ok ? 'OK' : 'FAIL', detail: String(detail).slice(0, 90) });

async function as(uid) {
  await c.query('reset role');
  await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await c.query('set local role authenticated');
}
async function tryQ(sql, params) {
  await c.query('savepoint t');
  try { const r = await c.query(sql, params); await c.query('release savepoint t'); return { rows: r.rows }; }
  catch (e) { await c.query('rollback to savepoint t'); return { error: e.message }; }
}

try {
  await c.query('begin');
  // Three test logins. The auth trigger must create their profiles.
  const ids = {};
  for (const r of ['admin', 'muhasebe', 'reklamci', 'user']) {
    const { rows } = await c.query(
      `insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
       values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $1, '{}', now(), now())
       returning id`, [`test-${r}@example.invalid`]);
    ids[r] = rows[0].id;
  }
  const prof = await c.query(`select count(*)::int n from profiles where id = any($1)`, [Object.values(ids)]);
  check('new login gets a profile', prof.rows[0].n === 4, prof.rows[0].n);
  await c.query(`update profiles set role = 'admin' where id = $1`, [ids.admin]);

  // Reklamcı = Batuhan Tosun's team member.
  const tm = (await c.query(`select id from team_members where full_name = 'Batuhan Tosun'`)).rows[0].id;
  await c.query(`update profiles set role = 'muhasebe' where id = $1`, [ids.muhasebe]);
  await c.query(`update profiles set role = 'reklamci', team_member_id = $2 where id = $1`, [ids.reklamci, tm]);

  const P = '2026-12-01';
  const own = (await c.query(
    `select s.id from subscriptions s join services v on v.id = s.service_id
     where v.kind = 'ads' and s.status = 'active' and s.responsible_id = $1 and s.ads_pricing = 'commission' limit 1`, [tm])).rows[0].id;
  const other = (await c.query(
    `select s.id from subscriptions s join services v on v.id = s.service_id
     where v.kind = 'ads' and s.status = 'active' and s.responsible_id <> $1 limit 1`, [tm])).rows[0].id;

  // Reklamcı
  await as(ids.reklamci);
  let r = await tryQ(`insert into ad_spends (subscription_id, period, spend, spend_currency) values ($1, $2, 50000, 'TRY') returning calculated_fee, entered_by`, [own, P]);
  check('reklamcı enters own spend', !r.error, r.error ?? `fee ${r.rows[0].calculated_fee}`);
  check('entered_by is the reklamcı', r.rows?.[0]?.entered_by === ids.reklamci);
  r = await tryQ(`insert into ad_spends (subscription_id, period, spend, spend_currency) values ($1, $2, 1000, 'TRY')`, [other, P]);
  check("reklamcı cannot enter another's spend", !!r.error, r.error);
  r = await tryQ(`select count(*)::int n from ad_spends where period = $1`, [P]);
  check('reklamcı sees only own spends', r.rows[0].n === 1, r.rows[0].n);
  r = await tryQ(`select run_billing($1, '[]'::jsonb)`, [P]);
  check('reklamcı cannot bill', !!r.error, r.error);

  // User (read-only)
  await as(ids.user);
  r = await tryQ(`insert into ad_spends (subscription_id, period, spend, spend_currency) values ($1, $2, 1, 'TRY')`, [other, P]);
  check('user cannot enter spends', !!r.error, r.error);
  r = await tryQ(`select dashboard_summary($1) d`, ['2026-11-01']);
  check('user sees the dashboard', !r.error, r.error ?? 'ok');
  r = await tryQ(`update profiles set role = 'admin' where id = $1`, [ids.user]);
  const still = (await c.query(`select role from profiles where id = $1`, [ids.user])).rows[0].role;
  check('user cannot make itself admin', still === 'user', still);

  // Muhasebe: preview + billing
  await as(ids.muhasebe);
  r = await tryQ(`select status, count(*)::int n from billing_preview($1) group by 1 order by 1`, [P]);
  check('preview December', !r.error, r.error ?? r.rows.map(x => `${x.status}:${x.n}`).join(' '));
  const lines = (await c.query(
    `select subscription_id, amount from billing_preview($1) where status = 'ready' and amount > 0`, [P])).rows;
  r = await tryQ(`select run_billing($1, $2::jsonb) n`, [P, JSON.stringify(lines)]);
  check('muhasebe bills December', !r.error && r.rows[0].n === lines.length, r.error ?? `${r.rows[0].n} of ${lines.length} lines`);
  r = await tryQ(`select count(*)::int n, sum(subtotal) s, bool_and(order_date = $1 and due_date = '2026-12-31') dates from orders where period = $1 and billing_run_id is not null`, [P]);
  check('orders created', r.rows[0].n === lines.length && r.rows[0].dates, `${r.rows[0].n} orders, ${r.rows[0].s} TRY net`);
  r = await tryQ(`select locked from ad_spends where subscription_id = $1 and period = $2`, [own, P]);
  check('billed spend is locked', r.rows[0]?.locked === true);
  r = await tryQ(`select run_billing($1, $2::jsonb) n`, [P, JSON.stringify(lines)]);
  check('second run bills nothing', r.rows?.[0]?.n === 0, r.error ?? r.rows[0].n);
  r = await tryQ(`select count(*)::int n from billing_preview($1) where status = 'billed'`, [P]);
  check('preview shows them billed', r.rows[0].n === lines.length, r.rows[0].n);

  // Locked spend cannot be changed by the reklamcı or muhasebe
  r = await tryQ(`update ad_spends set spend = 1 where subscription_id = $1 and period = $2 returning spend`, [own, P]);
  check('muhasebe cannot change a billed spend', !!r.error, r.error);
  await as(ids.reklamci);
  r = await tryQ(`update ad_spends set spend = 1 where subscription_id = $1 and period = $2 returning spend`, [own, P]);
  check('reklamcı cannot change a billed spend', !!r.error || r.rows.length === 0, r.error ?? 'no rows updated');

  // Payments (Tahsilat ekle on the customer card)
  const co = (await c.query(`select id from companies where name = 'Akdeniz Dental'`)).rows[0].id;
  r = await tryQ(`insert into payments (company_id, account_id, payment_date, currency, amount) values ($1, 2, current_date, 'TRY', 1000)`, [co]);
  check('reklamcı cannot enter a payment', !!r.error, r.error);
  await as(ids.user);
  r = await tryQ(`insert into payments (company_id, account_id, payment_date, currency, amount) values ($1, 2, current_date, 'TRY', 1000)`, [co]);
  check('user cannot enter a payment', !!r.error, r.error);
  r = await tryQ(`select count(*)::int n from companies_overview()`);
  check('user sees the customer list', !r.error && r.rows[0].n > 300, r.error ?? r.rows[0].n);

  await as(ids.muhasebe);
  const before = (await c.query(`select coalesce(sum(remaining),0) s from order_balances where company_id = $1`, [co])).rows[0].s;
  const oldest = (await c.query(
    `select o.id, b.remaining from orders o join order_balances b on b.order_id = o.id
     where o.company_id = $1 and b.remaining > 0 order by o.due_date_effective, o.id limit 1`, [co])).rows[0];
  r = await tryQ(`insert into payments (company_id, account_id, payment_date, currency, amount, notes)
                  values ($1, 2, current_date, 'TRY', 100000, 'test') returning id, entity_id, created_by`, [co]);
  check('muhasebe enters a payment', !r.error, r.error ?? `entity ${r.rows?.[0]?.entity_id}`);
  const pid = r.rows?.[0]?.id;
  check('payment remembers who entered it', r.rows?.[0]?.created_by === ids.muhasebe);
  r = await tryQ(`select order_id, amount from payment_allocations where payment_id = $1 order by amount desc`, [pid]);
  check('payment goes to the oldest open order first', r.rows.some(x => x.order_id === oldest.id), `${r.rows.length} orders`);
  const after = (await c.query(`select coalesce(sum(remaining),0) s from order_balances where company_id = $1`, [co])).rows[0].s;
  check('customer balance drops by the payment', Math.abs(Number(before) - Number(after) - 100000) < 0.01, `${before} → ${after}`);
  r = await tryQ(`insert into payments (company_id, account_id, payment_date, currency, amount, auto_allocate)
                  values ($1, 5, current_date, 'USD', 50, false) returning fx_rate, entity_id`, [co]);
  check('USD payment gets a rate, Dubai account → Global entity', !r.error && Number(r.rows[0].fx_rate) > 1 && r.rows[0].entity_id === 2,
    r.error ?? `rate ${r.rows[0].fx_rate}`);
  r = await tryQ(`select company_statement($1)->'balances' b`, [co]);
  check('cari kart shows the USD advance', !r.error && r.rows[0].b.some(x => x.currency === 'USD' && Number(x.advance) === 50),
    r.error ?? JSON.stringify(r.rows[0].b.map(x => [x.currency, x.advance])));

  // Orders (Sipariş ekle / düzenle)
  const svc = Object.fromEntries((await c.query(`select name, id from services where name in ('Reklam Ynt - Google', 'Web Hosting')`)).rows.map(x => [x.name, x.id]));
  r = await tryQ(`insert into orders (entity_id, company_id, service_id, order_date, currency, quantity, unit_price, invoice_type)
                  values (1, $1, $2, current_date, 'TRY', 2, 1000, 'faturali') returning id, tax_rate, tax, total, created_by`, [co, svc['Web Hosting']]);
  check('muhasebe adds an order, VAT 20%', !r.error && Number(r.rows[0].total) === 2400, r.error ?? `total ${r.rows?.[0]?.total}`);
  check('order remembers who added it', r.rows?.[0]?.created_by === ids.muhasebe);
  const webOrder = r.rows?.[0]?.id;
  r = await tryQ(`insert into orders (entity_id, company_id, service_id, order_date, currency, unit_price, invoice_type)
                  values (1, $1, $2, current_date, 'TRY', 5000, 'faturali') returning invoice_type, tax_rate, total`, [co, svc['Reklam Ynt - Google']]);
  check('faturalı ad order becomes tevkifatlı 14%', r.rows?.[0]?.invoice_type === 'tevkifatli' && Number(r.rows[0].total) === 5700, r.error ?? JSON.stringify(r.rows[0]));
  r = await tryQ(`insert into orders (entity_id, company_id, service_id, order_date, currency, unit_price, invoice_type)
                  values (2, $1, $2, current_date, 'USD', 30, 'faturasiz') returning id, fx_rate`, [co, svc['Web Hosting']]);
  const usdOrder = r.rows?.[0]?.id;
  check('USD order gets the day rate', !r.error && Number(r.rows[0].fx_rate) > 1, r.error ?? r.rows[0].fx_rate);
  r = await tryQ(`select paid, remaining from order_balances where order_id = $1`, [usdOrder]);
  check('new order picks up the USD advance', Number(r.rows[0].paid) === 30 && Number(r.rows[0].remaining) === 0, JSON.stringify(r.rows[0]));
  r = await tryQ(`update orders set unit_price = 10 where id = $1`, [usdOrder]);
  check('order cannot go below what was paid', !!r.error, r.error);
  r = await tryQ(`update orders set unit_price = 1500, notes = 'edited' where id = $1 returning total`, [webOrder]);
  check('muhasebe edits an order', !r.error && Number(r.rows[0].total) === 3600, r.error ?? r.rows[0].total);
  r = await tryQ(`delete from orders where id = $1 returning id`, [webOrder]);
  check('muhasebe cannot delete an order', !!r.error || r.rows.length === 0, r.error ?? 'no rows deleted');
  await as(ids.user);
  r = await tryQ(`insert into orders (entity_id, company_id, service_id, order_date, currency, unit_price) values (1, $1, $2, current_date, 'TRY', 1)`, [co, svc['Web Hosting']]);
  check('user cannot add an order', !!r.error, r.error);
  r = await tryQ(`select count(*)::int n from orders_search(date_trunc('month', current_date)::date)`);
  check('user sees the order list', !r.error && r.rows[0].n >= 3, r.error ?? r.rows[0].n);
  await as(ids.admin);
  r = await tryQ(`delete from orders where id = $1 returning id`, [usdOrder]);
  check('admin deletes an order', !r.error && r.rows.length === 1, r.error);
  r = await tryQ(`select unallocated from payment_unallocated where company_id = $1 and currency = 'USD'`, [co]);
  check('deleted order gives the advance back', Number(r.rows[0]?.unallocated) === 50, JSON.stringify(r.rows));

  // Expenses (Giderler)
  const maas = (await c.query(`select id from lookups where type = 'expense_category' and name = 'Maaş' limit 1`)).rows[0].id;
  const personel = (await c.query(`select parent_id from lookups where id = $1`, [maas])).rows[0].parent_id;
  await as(ids.muhasebe);
  r = await tryQ(`insert into expenses (category_id, account_id, expense_date, currency, amount, notes)
                  values ($1, 2, current_date, 'TRY', 1234.5, 'test') returning id, entity_id, created_by`, [maas]);
  check('muhasebe adds an expense', !r.error && r.rows[0].entity_id === 1, r.error ?? `entity ${r.rows?.[0]?.entity_id}`);
  check('expense remembers who added it', r.rows?.[0]?.created_by === ids.muhasebe);
  const exp = r.rows?.[0]?.id;
  r = await tryQ(`insert into expenses (category_id, account_id, expense_date, currency, amount) values ($1, 5, current_date, 'GBP', 100) returning fx_rate, entity_id`, [maas]);
  check('GBP expense on Dubai account: day rate, Global entity', !r.error && Number(r.rows[0].fx_rate) > 1 && r.rows[0].entity_id === 2, r.error ?? JSON.stringify(r.rows[0]));
  r = await tryQ(`insert into expenses (category_id, account_id, expense_date, currency, amount) values ($1, 2, current_date, 'TRY', 10)`, [personel]);
  check('an expense type alone is not accepted', !!r.error, r.error);
  r = await tryQ(`insert into expenses (category_id, expense_date, currency, amount) values ($1, current_date, 'TRY', 10)`, [maas]);
  check('a new expense needs an account', !!r.error, r.error);
  r = await tryQ(`insert into expenses (category_id, account_id, expense_date, currency, amount) values ($1, 2, current_date, 'TRY', 0)`, [maas]);
  check('amount must be above zero', !!r.error, r.error);
  r = await tryQ(`update expenses set amount = 2000, account_id = 5 where id = $1 returning entity_id`, [exp]);
  check('changing the account moves the expense to that company', !r.error && r.rows[0].entity_id === 2, r.error ?? r.rows[0].entity_id);
  r = await tryQ(`select count(*)::int n, sum(amount_try) s from expenses_search(date_trunc('month', current_date)::date, null, $1)`, [personel]);
  check('expense list filters by type', !r.error && r.rows[0].n >= 2, r.error ?? JSON.stringify(r.rows[0]));
  r = await tryQ(`delete from expenses where id = $1 returning id`, [exp]);
  check('muhasebe cannot delete an expense', !!r.error || r.rows.length === 0, r.error ?? 'no rows deleted');
  await as(ids.user);
  r = await tryQ(`insert into expenses (category_id, account_id, expense_date, currency, amount) values ($1, 2, current_date, 'TRY', 10)`, [maas]);
  check('user cannot add an expense', !!r.error, r.error);
  await as(ids.admin);
  r = await tryQ(`delete from expenses where id = $1 returning id`, [exp]);
  check('admin deletes an expense', !r.error && r.rows.length === 1, r.error);

  // Accounts (Kasa & Hesaplar). Account 1 = Terapi-Ankara (cash, TRY), 3 = YapıKredi (TRY), 5 = Dubai (AED).
  const bal = async id => Number((await c.query(`select balance from account_balances() where id = $1`, [id])).rows[0].balance);
  await as(ids.muhasebe);
  r = await tryQ(`update accounts set opening_balance = 1000, opening_date = current_date - 10 where id = 1`);
  check('muhasebe cannot set an opening balance', !!r.error, r.error);
  await as(ids.admin);
  r = await tryQ(`update accounts set opening_balance = 1000, opening_date = current_date - 10 where id in (1, 3)`);
  check('admin sets opening balances', !r.error, r.error);
  r = await tryQ(`update accounts set opening_balance = 500, opening_date = current_date - 10 where id = 5`);
  const cash0 = await bal(1);
  await as(ids.muhasebe);
  await tryQ(`insert into payments (company_id, account_id, payment_date, currency, amount) values ($1, 1, current_date, 'TRY', 300)`, [co]);
  await tryQ(`insert into payments (company_id, account_id, payment_date, currency, amount) values ($1, 1, current_date - 20, 'TRY', 999)`, [co]);
  await tryQ(`insert into expenses (category_id, account_id, expense_date, currency, amount) values ($1, 1, current_date, 'TRY', 50)`, [maas]);
  r = await tryQ(`insert into account_transfers (from_account, to_account, transfer_date, amount) values (1, 3, current_date, 200) returning to_amount`);
  check('same-currency transfer receives the same amount', !r.error && Number(r.rows[0].to_amount) === 200, r.error ?? r.rows[0].to_amount);
  check('cash balance = opening + payment − expense − transfer (older payment ignored)', await bal(1) === cash0 + 300 - 50 - 200, `${cash0} → ${await bal(1)}`);
  check('bank balance gets the transfer', await bal(3) === 1200, await bal(3));
  r = await tryQ(`insert into account_transfers (from_account, to_account, transfer_date, amount, to_amount) values (3, 5, current_date, 1000, 80)`);
  check('cross-currency transfer', !r.error && await bal(3) === 200 && await bal(5) === 580, r.error ?? `${await bal(3)} / ${await bal(5)}`);
  r = await tryQ(`select kind, amount_in, amount_out, balance from account_statement(1, current_date - 30, current_date) order by day, kind`);
  check('statement shows the movements with a running balance', !r.error && r.rows.length === 3 && Number(r.rows.at(-1).balance) === 1050,
    r.error ?? JSON.stringify(r.rows.map(x => [x.kind, x.balance])));
  r = await tryQ(`insert into account_transfers (from_account, to_account, transfer_date, amount) values (1, 1, current_date, 5)`);
  check('transfer to the same account is refused', !!r.error, r.error);
  await as(ids.user);
  r = await tryQ(`insert into account_transfers (from_account, to_account, transfer_date, amount) values (1, 3, current_date, 5)`);
  check('user cannot make a transfer', !!r.error, r.error);
  r = await tryQ(`select count(*)::int n from account_balances()`);
  check('user sees the account balances', !r.error && r.rows[0].n === 8, r.error ?? r.rows[0].n);

  // Customers and contacts
  r = await tryQ(`insert into companies (name) values ('Test Klinik')`);
  check('user cannot add a customer', !!r.error, r.error);
  await as(ids.muhasebe);
  r = await tryQ(`insert into companies (name, website) values ('  Test   Klinik ', ' ') returning id, name, website`);
  check('muhasebe adds a customer, name tidied', !r.error && r.rows[0].name === 'Test Klinik' && r.rows[0].website === null, r.error ?? JSON.stringify(r.rows[0]));
  const newCo = r.rows?.[0]?.id;
  r = await tryQ(`insert into companies (name) values ('test klinik')`);
  check('same name in other case is refused', !!r.error, r.error);
  r = await tryQ(`insert into contacts (full_name, email) values ('Ayşe Test', ' AYSE@Example.com ') returning id, email`);
  check('contact e-mail is tidied', !r.error && r.rows[0].email === 'ayse@example.com', r.error ?? r.rows[0].email);
  const k1 = r.rows[0].id;
  const k2 = (await c.query(`insert into contacts (full_name) values ('Mehmet Test') returning id`)).rows[0].id;
  r = await tryQ(`insert into company_contacts (company_id, contact_id, is_primary) values ($1, $2, true), ($1, $3, true)`, [newCo, k1, k2]);
  check('only one main contact per customer', !!r.error, r.error);

  // Subscriptions
  const sw = (await c.query(`select id from services where name = 'SEO Çalışması TR'`)).rows[0].id;
  const sa = svc['Reklam Ynt - Google'];
  r = await tryQ(`insert into subscriptions (company_id, service_id, currency, entity_id, start_date) values ($1, $2, 'TRY', 1, current_date)`, [newCo, sw]);
  check('monthly service needs a price', !!r.error, r.error);
  r = await tryQ(`insert into subscriptions (company_id, service_id, currency, entity_id, start_date, unit_price) values ($1, $2, 'TRY', 1, current_date, 15000) returning id`, [newCo, sw]);
  check('muhasebe adds a monthly subscription', !r.error, r.error);
  const fixedSub = r.rows?.[0]?.id;
  r = await tryQ(`insert into subscriptions (company_id, service_id, currency, entity_id, start_date, ads_pricing, ratio) values ($1, $2, 'TRY', 1, current_date, 'commission', 1.5)`, [newCo, sa]);
  check('commission over 100% is refused', !!r.error, r.error);
  r = await tryQ(`insert into subscriptions (company_id, service_id, currency, entity_id, start_date, ads_pricing, ratio, invoice_type)
                  values ($1, $2, 'TRY', 1, date_trunc('month', current_date)::date, 'commission', 0.10, 'faturali') returning id, invoice_type`, [newCo, sa]);
  check('ad subscription added, invoiced tevkifatlı', !r.error && r.rows[0].invoice_type === 'tevkifatli', r.error ?? r.rows[0].invoice_type);
  const adSub = r.rows?.[0]?.id;
  r = await tryQ(`insert into subscriptions (company_id, service_id, currency, entity_id, start_date, ads_pricing, ratio) values ($1, $2, 'TRY', 1, current_date, 'commission', 0) returning id`, [newCo, sa]);
  check('0% commission (free) is allowed', !r.error, r.error);
  r = await tryQ(`update subscriptions set status = 'ended' where id = $1`, [fixedSub]);
  check('ending needs an end date', !!r.error, r.error);
  r = await tryQ(`update subscriptions set status = 'ended', end_date = current_date - 400 where id = $1`, [fixedSub]);
  check('end date before start is refused', !!r.error, r.error);
  r = await tryQ(`update subscriptions set status = 'ended', end_date = current_date where id = $1`, [fixedSub]);
  check('subscription can be ended', !r.error, r.error);
  await c.query('reset role');
  await c.query(`insert into ad_spends (subscription_id, period, spend, spend_currency) values ($1, date_trunc('month', current_date)::date, 100000, 'TRY')`, [adSub]);
  await as(ids.muhasebe);
  r = await tryQ(`update subscriptions set ratio = 0.15 where id = $1`, [adSub]);
  const fee = (await c.query(`select calculated_fee from ad_spends where subscription_id = $1`, [adSub])).rows[0].calculated_fee;
  check('new rate recalculates the unbilled spend', !r.error && Number(fee) === 15000, r.error ?? fee);
  r = await tryQ(`update subscriptions set notes = 'not düzeltildi' where id = 197`);
  check('an old subscription with odd pricing can still be edited', !r.error, r.error);
  const billedSub = (await c.query(`select subscription_id from orders where subscription_id is not null limit 1`)).rows[0]?.subscription_id;
  r = await tryQ(`update subscriptions set service_id = $2 where id = $1`, [billedSub, sw]);
  check('a billed subscription keeps its service', !!r.error, r.error);
} finally {
  await c.query('rollback');
  await c.end();
}
console.table(results);
if (results.some(r => r.ok !== 'OK')) process.exitCode = 1;
