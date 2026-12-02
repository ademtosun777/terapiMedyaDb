// Imports the terapi_db Google Sheets history into Supabase.
// Safe to re-run: it empties the imported tables and loads everything again in ONE transaction.
// Nothing is written unless every step succeeds.
//
//   npm run import:run            -> import and commit
//   npm run import:run -- --dry   -> import, print the report, roll back
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { readSheet, num, pct, date, cur, bool, nameKey, dbUrl, CSV_DIR } from './lib.mjs';
import { COUNTRIES, SHEET_COUNTRY, SHEET_CITY } from './data/world.mjs';

const DRY = process.argv.includes('--dry');
const report = { warnings: [] };
const warn = (m) => report.warnings.push(m);

// Same company entered under two customer numbers: [kept CID, merged CID]
const COMPANY_MERGES = [[348, 354], [11, 119], [1, 24], [8, 15]];

// Fixed rates from TLookUps (TRY per unit). Used as fx_rate on history until TCMB rates are loaded.
const SHEET_FX = { TRY: 1, USD: 42.95, EUR: 50.16, GBP: 57.77, AED: 11.69, CAD: 31.01 };

const firstOfMonth = (d) => (d ? d.slice(0, 8) + '01' : null);
const r2 = (n) => Math.round(n * 100) / 100;

const client = new pg.Client({ connectionString: dbUrl(), ssl: { rejectUnauthorized: false } });
await client.connect();
const q = (sql, params) => client.query(sql, params);
const one = async (sql, params) => (await q(sql, params)).rows[0];

// Inserts many rows in chunks. rows = array of objects with the same keys.
async function insertMany(table, rows, returning = 'id') {
  const out = [];
  if (!rows.length) return out;
  const cols = Object.keys(rows[0]);
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    const params = [];
    const values = chunk.map((r) => '(' + cols.map((c) => { params.push(r[c]); return '$' + params.length; }).join(',') + ')');
    const res = await q(`insert into ${table} (${cols.join(',')}) values ${values.join(',')}${returning ? ' returning ' + returning : ''}`, params);
    out.push(...res.rows);
  }
  return out;
}

try {
  // The app is live since 2026-12-02: this import empties the tables and loads the old sheets again,
  // which would delete everything entered in the app. It refuses once the app has its own records.
  const live = await one(`select (select count(*) from payments where not is_legacy) p,
                                 (select count(*) from orders where created_by is not null) o,
                                 (select count(*) from profiles) u`);
  if ((Number(live.p) || Number(live.o) || Number(live.u)) && !process.argv.includes('--i-know-this-deletes-live-data')) {
    throw new Error(`The app already has its own data (${live.p} payments, ${live.o} orders, ${live.u} logins). ` +
      'This import would delete it. Not running.')
  }
  await q('begin');

  // ───────────── 0. Empty everything the import owns ─────────────
  // No CASCADE: entities and accounts point at lookups and must survive.
  await q(`truncate payment_allocations, payments, orders, planned_orders, ad_spends, billing_runs,
           subscriptions, expenses, company_legacy_ids, company_contacts, contacts, companies,
           profiles, team_members, services restart identity`);
  await q('update entities set country_id = null');
  await q('delete from lookups');
  await q("select setval(pg_get_serial_sequence('lookups','id'), 1, false)");
  const kept = await one('select (select count(*) from entities) e, (select count(*) from accounts) a');
  if (Number(kept.e) !== 2 || Number(kept.a) !== 8) throw new Error(`Entities/accounts missing: ${kept.e} entities, ${kept.a} accounts`);

  // ───────────── 1. Lookups ─────────────
  const lk = { country: new Map(), city: new Map(), sector: new Map(), department: new Map(),
               expense_type: new Map(), expense_category: new Map() };
  const addLookup = async (type, name, extra = {}) => {
    const key = type === 'city' ? `${extra.parent_id}|${name}` : type === 'expense_category' ? name : name;
    if (lk[type].has(key)) return lk[type].get(key);
    const row = await one(
      'insert into lookups (type, name, name_en, code, parent_id, is_capital, sort_order) values ($1,$2,$3,$4,$5,$6,$7) returning id',
      [type, name, extra.name_en ?? null, extra.code ?? null, extra.parent_id ?? null, extra.is_capital ?? false, extra.sort_order ?? 0]);
    lk[type].set(key, row.id);
    return row.id;
  };

  // Only countries that are actually used: the two entities' countries and the customers' countries.
  // More can be added from the app when a customer from a new country comes in.
  const usedIso = new Set(['TR', 'AE', ...Object.values(SHEET_COUNTRY), ...Object.values(SHEET_CITY).map((c) => c[0])]);
  const countryId = {};
  for (const [iso, tr, en, capTr, capEn] of COUNTRIES.filter((c) => usedIso.has(c[0]))) {
    countryId[iso] = await addLookup('country', tr, { name_en: en, code: iso, sort_order: iso === 'TR' ? -1 : 0 });
    await addLookup('city', capTr, { name_en: capEn, parent_id: countryId[iso], is_capital: true });
  }
  // Cities: only the capitals above plus the cities that appear in the data (added below).

  const cityOf = async (sheetCity, sheetCountry) => {
    if (!sheetCountry) return { country: null, city: null };
    const iso = SHEET_COUNTRY[sheetCountry];
    if (!iso) { warn(`Unknown country "${sheetCountry}"`); return { country: null, city: null }; }
    if (!sheetCity) return { country: countryId[iso], city: null };
    const m = SHEET_CITY[sheetCity];
    const cIso = m ? m[0] : iso;
    const name = m ? m[1] : sheetCity;
    const city = await addLookup('city', name, { name_en: m?.[2] ?? name, parent_id: countryId[cIso] });
    return { country: countryId[cIso], city };
  };

  // TLookUps columns: Services 0, Expense 2, Type 3, Sectors 7, Departments 9
  const tl = parse(fs.readFileSync(path.join(CSV_DIR, 'terapi_db_lightweight - TLookUps.csv'), 'utf8'), { relax_column_count: true }).slice(1);
  const col = (i) => [...new Set(tl.map((r) => (r[i] || '').trim()).filter(Boolean))];
  for (const s of col(7)) await addLookup('sector', s);
  for (const d of col(9)) await addLookup('department', d);
  const expenseTypeOf = new Map();
  for (const r of tl) {
    const e = (r[2] || '').trim(), t = (r[3] || '').trim();
    if (!e || !t) continue;
    const tid = await addLookup('expense_type', t);
    await addLookup('expense_category', e, { parent_id: tid });
    expenseTypeOf.set(e, t);
  }

  await q("update entities set country_id = $1 where name = 'Terapi Medya'", [countryId.TR]);
  await q("update entities set country_id = $1 where name = 'Terapi Media Global'", [countryId.AE]);
  const entity = Object.fromEntries((await q('select name, id from entities')).rows.map((r) => [r.name, r.id]));
  const entityFor = (currency) => (currency === 'AED' ? entity['Terapi Media Global'] : entity['Terapi Medya']);

  // ───────────── 2. Services ─────────────
  const orders = readSheet('Orders').filter((o) => o.CID && o.CID !== '#N/A' && date(o.Date));
  const ads = readSheet('AdsBudgets').filter((a) => a.CID && a.CID !== '#N/A' && date(a.Date));
  const cont = readSheet('ContOrders', 'rID').filter((c) => c.CID && c.CID !== '#N/A' && c.Service);
  const planned = readSheet('Planned', 'rID').filter((c) => c.CID && c.CID !== '#N/A' && c.Service);
  const adsNow = readSheet('AdsCalcAuto', 'rID').filter((c) => c.CID && c.CID !== '#N/A' && c.Service);

  const serviceId = new Map();
  const serviceNames = new Set([...col(0), ...orders.map((o) => o.Service), ...ads.map((a) => a.Service),
    ...cont.map((c) => c.Service), ...planned.map((c) => c.Service)].map((s) => (s || '').trim()).filter(Boolean));
  for (const s of serviceNames) {
    const r = await one('insert into services (name, kind) values ($1, $2) returning id', [s, /^Reklam Ynt/i.test(s) ? 'ads' : 'fixed']);
    serviceId.set(s, r.id);
  }

  // ───────────── 3. Team ─────────────
  const team = readSheet('TerapiTeam', 'id').filter((t) => t['Name Surmame'] && /^\d+$/.test(t.id));
  const teamId = new Map();
  for (const t of team) {
    const dep = t.Department ? await addLookup('department', t.Department) : null;
    const r = await one(
      `insert into team_members (legacy_id, full_name, firm, phone, email, address, department_id, start_date, end_date, active, notes)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [Number(t.id), t['Name Surmame'], t.Firm || null, t.Phone || null, t.Email || null, t.Address || null, dep,
       date(t['Start Date']), date(t['End Date']), bool(t.Active), t.Notes || null]);
    teamId.set(nameKey(t['Name Surmame']), r.id);
  }
  const addedTeam = [];
  const responsible = async (name) => {
    if (!name) return null;
    const k = nameKey(name);
    if (!teamId.has(k)) {
      const r = await one("insert into team_members (full_name, active, notes) values ($1, false, 'Eski kayıtlarda sorumlu olarak geçiyor, ekip listesinde yoktu') returning id", [name]);
      teamId.set(k, r.id);
      addedTeam.push(name);
    }
    return teamId.get(k);
  };

  // ───────────── 4. Companies & contacts ─────────────
  const customers = readSheet('Customers').filter((c) => /^\d+$/.test(c.ID));
  const mergedInto = new Map(COMPANY_MERGES.map(([keep, drop]) => [drop, keep]));
  const companyOf = new Map();   // legacy CID -> company id
  const companyName = new Map(); // company id -> name
  const byCid = new Map(customers.map((c) => [Number(c.ID), c]));

  for (const c of customers.sort((a, b) => Number(a.ID) - Number(b.ID))) {
    const cid = Number(c.ID);
    if (mergedInto.has(cid)) continue;
    const loc = await cityOf(c.City, c.Country);
    const sector = c.Sector ? await addLookup('sector', c.Sector) : null;
    const name = c.Company || c.Customer;
    const r = await one(
      `insert into companies (legacy_cid, name, sector_id, country_id, city_id, since, notes)
       values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [cid, name, sector, loc.country, loc.city, date(c.Since), c.Notes || null]);
    companyOf.set(cid, r.id);
    companyName.set(r.id, name);
  }
  for (const [drop, keep] of mergedInto) companyOf.set(drop, companyOf.get(keep));
  for (const c of customers)
    await q('insert into company_legacy_ids (legacy_cid, company_id, legacy_name) values ($1,$2,$3)',
      [Number(c.ID), companyOf.get(Number(c.ID)), `${c.Company} | ${c.Customer}`]);

  // One contact per person; the same phone number means the same person.
  const contactByKey = new Map();
  let contactLinks = 0;
  for (const c of customers) {
    if (!c.Customer || c.Customer.startsWith('New Customer')) continue;
    const phone = (c.Contact || '').replace(/\D/g, '');
    const key = phone.length >= 7 ? 'p' + phone.slice(-10) : 'n' + nameKey(c.Customer);
    let id = contactByKey.get(key);
    if (!id) {
      id = (await one('insert into contacts (full_name, phone, email) values ($1,$2,$3) returning id',
        [c.Customer, c.Contact || null, c.Email || null])).id;
      contactByKey.set(key, id);
    }
    const res = await q('insert into company_contacts (company_id, contact_id, is_primary) values ($1,$2,true) on conflict do nothing',
      [companyOf.get(Number(c.ID)), id]);
    contactLinks += res.rowCount;
  }

  const companyFor = (cid, label, customerName) => {
    let id = companyOf.get(Number(cid));
    if (!id && customerName) {
      const m = customers.find((c) => nameKey(c.Customer) === nameKey(customerName));
      if (m) { id = companyOf.get(Number(m.ID)); warn(`${label}: CID "${cid}" not found, matched by name "${customerName}" -> CID ${m.ID}`); }
    }
    if (!id) warn(`${label}: no customer for CID "${cid}" (${customerName}) - skipped`);
    return id;
  };

  // ───────────── 5. Orders ─────────────
  const invoiceOf = (taxText) => {
    const rate = num(taxText);
    if (!rate) return { invoice_type: 'faturasiz', tax_rate: 0 };
    if (Math.round(rate) === 14) return { invoice_type: 'tevkifatli', tax_rate: 14 };
    return { invoice_type: 'faturali', tax_rate: rate };
  };

  const orderRows = [];
  let priceAdjusted = 0;
  for (const o of orders) {
    const company_id = companyFor(o.CID, `Order ${o.ID}`, o.Customer);
    if (!company_id) continue;
    const currency = cur(o.Currency);
    const inv = invoiceOf(o['Tax %']);
    const quantity = num(o.Piece) || 1;
    let unit_price = num(o.PcsPrice) ?? 0;
    const sheetTotal = num(o.TaxedTotal) ?? 0;
    let notes = o.Notes || null;
    if (Math.abs(r2(quantity * unit_price * (1 + inv.tax_rate / 100)) - sheetTotal) > 0.05) {
      // The sheet total was typed over; keep the sheet's total and note the original price.
      const fixed = r2(sheetTotal / (1 + inv.tax_rate / 100) / quantity);
      notes = [notes, `Tablodaki birim fiyat ${o.PcsPrice}, toplam ${o.TaxedTotal} olarak girilmişti`].filter(Boolean).join(' · ');
      unit_price = fixed;
      priceAdjusted++;
    }
    const project = o.CCompany && nameKey(o.CCompany) !== nameKey(companyName.get(company_id)) ? o.CCompany : null;
    orderRows.push({
      legacy_id: /^\d+$/.test(o.ID) ? Number(o.ID) : null,
      entity_id: entityFor(currency), company_id, service_id: serviceId.get(o.Service.trim()),
      period: /^Reklam Ynt/i.test(o.Service) ? firstOfMonth(date(o.Date)) : null,
      order_date: date(o.Date), due_date: date(o.DueDate), completed_date: date(o.Completed),
      currency, fx_rate: SHEET_FX[currency] ?? 1, cost: num(o.Cost) || 0, quantity, unit_price,
      invoice_type: inv.invoice_type, tax_rate: inv.tax_rate,
      responsible_id: await responsible(o.Responsible), done: bool(o.Done),
      legacy_paid: Math.min(num(o.PaidTotal) || 0, sheetTotal) || 0, project, notes,
    });
  }
  await insertMany('orders', orderRows, null);

  // ───────────── 6. Payments (history, not allocated) ─────────────
  const paymentRows = [];
  for (const p of readSheet('Payments').filter((p) => date(p.Date))) {
    let amount = num(p.Payment);
    if (/,,/.test(p.Payment)) { amount = num(p.Payment.replace(',,', ',')); warn(`Payment ${p.ID}: amount "${p.Payment}" read as ${amount}`); }
    if (!amount || amount <= 0) { warn(`Payment ${p.ID}: amount "${p.Payment}" - skipped`); continue; }
    const company_id = companyFor(p.CID, `Payment ${p.ID}`, p.Customer);
    if (!company_id) continue;
    const currency = cur(p.Currency);
    paymentRows.push({
      legacy_id: Number(p.ID), company_id, account_id: null, entity_id: entityFor(currency),
      payment_date: date(p.Date), currency, fx_rate: SHEET_FX[currency] ?? 1, amount,
      notes: p.PaymentNote || null, is_legacy: true, auto_allocate: false,
    });
  }
  await insertMany('payments', paymentRows, null);

  // ───────────── 7. Expenses (history, account unknown) ─────────────
  const expenseRows = [];
  for (const e of readSheet('Expenses').filter((e) => e.Expense && date(e.Date))) {
    let cat = lk.expense_category.get(e.Expense);
    if (!cat) {
      const tid = await addLookup('expense_type', e.ExpenseType || 'Diğer');
      cat = await addLookup('expense_category', e.Expense, { parent_id: tid });
    }
    const currency = cur(e.Currency);
    expenseRows.push({
      legacy_id: Number(e.ID) || null, category_id: cat, account_id: null, entity_id: entity['Terapi Medya'],
      expense_date: date(e.Date), currency, fx_rate: SHEET_FX[currency] ?? 1, amount: num(e.Payment) || 0,
      notes: e.PaymentNote || null, is_legacy: true,
    });
  }
  await insertMany('expenses', expenseRows, null);

  // ───────────── 8. Ad subscriptions and monthly ad spends ─────────────
  // A client can have two ad accounts on the same service in the same month, so each
  // parallel row becomes its own subscription ("slot").
  const activeAds = new Set(adsNow.map((a) => `${companyOf.get(Number(a.CID))}|${a.Service}`));
  const groups = new Map();
  const slotCount = new Map();
  for (const a of ads.sort((x, y) => Number(x.ID) - Number(y.ID))) {
    const company_id = companyFor(a.CID, `Ad spend ${a.ID}`, a.Customer);
    if (!company_id || !a.Service) continue;
    const period = firstOfMonth(date(a.Date));
    const pk = `${company_id}|${a.Service}|${period}`;
    const slot = (slotCount.get(pk) || 0) + 1;
    slotCount.set(pk, slot);
    const gk = `${company_id}|${a.Service}|${slot}`;
    if (!groups.has(gk)) groups.set(gk, { company_id, service: a.Service, slot, rows: [] });
    groups.get(gk).rows.push({ ...a, period });
  }
  // invoice type of a subscription = the one used on its latest order
  const latestInvoice = new Map();
  for (const o of orderRows.slice().sort((a, b) => a.order_date.localeCompare(b.order_date)))
    latestInvoice.set(`${o.company_id}|${o.service_id}`, o.invoice_type);

  let adSpendCount = 0, overrides = 0;
  for (const g of groups.values()) {
    g.rows.sort((a, b) => a.period.localeCompare(b.period));
    const last = g.rows.at(-1);
    const fixed = last.Ratio.trim() === '-%';
    const currency = cur(last.Currency);
    const active = g.slot === 1 && activeAds.has(`${g.company_id}|${g.service}`);
    const sid = serviceId.get(g.service);
    const sub = await one(
      `insert into subscriptions (company_id, service_id, entity_id, currency, unit_price, invoice_type, responsible_id,
         ads_pricing, ratio, min_fee, start_date, end_date, status, notes)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
      [g.company_id, sid, entityFor(currency), currency, fixed ? num(last.TerapiShare) : null,
       latestInvoice.get(`${g.company_id}|${sid}`) || 'faturali', await responsible(last.Responsible),
       fixed ? 'fixed_fee' : 'commission', fixed ? null : pct(last.Ratio), fixed ? null : num(last.BasePrice),
       g.rows[0].period, active ? null : last.period, active ? 'active' : 'ended',
       g.slot > 1 ? `${g.slot}. reklam hesabı` : null]);
    const spendRows = [];
    for (const a of g.rows) {
      const isFixed = a.Ratio.trim() === '-%';
      const spend = num(a.Budget) || 0;
      const sheetFee = num(a.TerapiShare) || 0;
      const calc = isFixed ? sheetFee
        : (!spend || !pct(a.Ratio)) ? 0 : r2(Math.max(spend * pct(a.Ratio), num(a.BasePrice) || 0));
      const override = Math.abs(calc - sheetFee) > 0.05;
      if (override) overrides++;
      spendRows.push({
        subscription_id: sub.id, period: a.period, spend, spend_currency: cur(a.Currency) || currency,
        calculated_fee: calc, override_fee: override ? sheetFee : null,
        override_reason: override ? 'Tablodaki tutar' : null, locked: true,
        notes: [a['Ad Notes'], isFixed ? 'Sabit ücret' : `Oran ${a.Ratio}, alt sınır ${a.BasePrice || '-'}`].filter(Boolean).join(' · '),
      });
    }
    await insertMany('ad_spends', spendRows, null);
    adSpendCount += spendRows.length;
  }

  // ───────────── 9. Fixed monthly subscriptions (ContOrders = this month's template) ─────────────
  const firstOrder = new Map();
  for (const o of orderRows) {
    const k = `${o.company_id}|${o.service_id}`;
    if (!firstOrder.has(k) || o.order_date < firstOrder.get(k)) firstOrder.set(k, o.order_date);
  }
  let fixedSubs = 0;
  for (const c of cont.filter((c) => !/^Reklam Ynt/i.test(c.Service))) {
    const company_id = companyFor(c.CID, `ContOrders ${c.Customer}`, c.Customer);
    if (!company_id) continue;
    const currency = cur(c.Currency);
    const sid = serviceId.get(c.Service.trim());
    await q(`insert into subscriptions (company_id, service_id, entity_id, currency, unit_price, invoice_type, cost,
               responsible_id, start_date, status, notes)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'active',$10)`,
      [company_id, sid, entityFor(currency), currency, num(c.PcsPrice) || 0, invoiceOf(c['Tax %']).invoice_type,
       num(c.Cost) || 0, await responsible(c.Responsible), firstOrder.get(`${company_id}|${sid}`) || '2026-11-01', c.Notes || null]);
    fixedSubs++;
  }

  // ───────────── 10. Planned orders ─────────────
  const plannedRows = [];
  for (const c of planned) {
    const company_id = companyFor(c.CID, `Planned ${c.Customer}`, c.Customer);
    if (!company_id) continue;
    const currency = cur(c.Currency);
    const inv = invoiceOf(c['Tax %']);
    const quantity = num(c.Piece) || 1, unit_price = num(c.PcsPrice) || 0;
    plannedRows.push({
      entity_id: entityFor(currency), company_id, service_id: serviceId.get(c.Service.trim()),
      order_date: date(c.Date) || '2026-12-01', due_date: date(c.DueDate), currency, fx_rate: SHEET_FX[currency] ?? 1,
      cost: num(c.Cost) || 0, quantity, unit_price, invoice_type: inv.invoice_type, tax_rate: inv.tax_rate,
      subtotal: r2(quantity * unit_price), tax: r2(quantity * unit_price * inv.tax_rate / 100),
      total: r2(quantity * unit_price * (1 + inv.tax_rate / 100)),
      responsible_id: await responsible(c.Responsible), done: false, notes: c.Notes || null,
    });
  }
  await insertMany('planned_orders', plannedRows, null);

  // ───────────── 11. Reconcile with the sheets ─────────────
  const sheetSum = (rows, f) => rows.reduce((a, r) => a + (num(f(r)) || 0), 0);
  const recon = [];
  for (const c of ['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD']) {
    const so = orders.filter((o) => cur(o.Currency) === c);
    const db = await one(`select coalesce(sum(o.total),0) total, coalesce(sum(b.remaining),0) remaining, count(*) n
                          from orders o join order_balances b on b.order_id = o.id where o.currency = $1`, [c]);
    const dp = await one('select coalesce(sum(amount),0) s, count(*) n from payments where currency = $1', [c]);
    recon.push({
      currency: c,
      orders_sheet: so.length, orders_db: Number(db.n),
      total_sheet: r2(sheetSum(so, (o) => o.TaxedTotal)), total_db: Number(db.total),
      receivable_sheet: r2(sheetSum(so, (o) => o.Remained)), receivable_db: Number(db.remaining),
      payments_db: Number(dp.s),
    });
  }
  const counts = (await q(`select 'lookups' t, count(*) from lookups union all select 'countries', count(*) from lookups where type='country'
    union all select 'cities', count(*) from lookups where type='city' union all select 'companies', count(*) from companies
    union all select 'contacts', count(*) from contacts union all select 'team_members', count(*) from team_members
    union all select 'services', count(*) from services union all select 'orders', count(*) from orders
    union all select 'payments', count(*) from payments union all select 'expenses', count(*) from expenses
    union all select 'subscriptions', count(*) from subscriptions union all select 'active subscriptions', count(*) from subscriptions where status='active'
    union all select 'ad_spends', count(*) from ad_spends union all select 'planned_orders', count(*) from planned_orders`)).rows;

  Object.assign(report, {
    counts: Object.fromEntries(counts.map((r) => [r.t, Number(r.count)])),
    reconciliation: recon,
    orders_with_typed_over_total: priceAdjusted,
    ad_spends_with_manual_fee: overrides,
    ad_spend_rows: adSpendCount,
    fixed_subscriptions: fixedSubs,
    contact_links: contactLinks,
    team_members_added_from_orders: addedTeam,
  });

  await q(DRY ? 'rollback' : 'commit');
  report.result = DRY ? 'DRY RUN - rolled back' : 'COMMITTED';
} catch (e) {
  await q('rollback');
  report.result = 'FAILED - rolled back';
  report.error = e.message + (e.detail ? ' | ' + e.detail : '') + (e.where ? ' | ' + e.where : '');
  process.exitCode = 1;
} finally {
  await client.end();
  fs.mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
  fs.writeFileSync(new URL('./out/report.json', import.meta.url), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
