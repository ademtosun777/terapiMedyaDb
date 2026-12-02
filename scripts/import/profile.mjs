// Prints what the import has to deal with. Reads the CSVs only, writes nothing.
import { readSheet, num, date, cur, nameKey } from './lib.mjs';

const count = (arr, f) => {
  const m = new Map();
  for (const x of arr) { const k = f(x); m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};

const customers = readSheet('Customers');
const orders = readSheet('Orders');
const payments = readSheet('Payments');
const expenses = readSheet('Expenses');
const ads = readSheet('AdsBudgets');
const team = readSheet('TerapiTeam', 'id');
const cont = readSheet('ContOrders', 'rID');

console.log('rows', { customers: customers.length, orders: orders.length, payments: payments.length,
  expenses: expenses.length, ads: ads.length, team: team.length, cont: cont.length });

const cids = new Set(customers.map((c) => c.ID));
console.log('customers bad ids', customers.filter((c) => !/^\d+$/.test(c.ID)).map((c) => c.ID + ':' + c.Customer));
console.log('dup customer ids', count(customers, (c) => c.ID).filter(([, n]) => n > 1));

// same company written differently
const byKey = new Map();
for (const c of customers) {
  const k = nameKey(c.Company || c.Customer);
  if (!byKey.has(k)) byKey.set(k, []);
  byKey.get(k).push(`${c.ID}:${c.Company}|${c.Customer}`);
}
console.log('possible duplicates', [...byKey.values()].filter((v) => v.length > 1));

console.log('countries', count(customers, (c) => c.Country));
console.log('cities', count(customers, (c) => c.City + ' / ' + c.Country).map((x) => x.join('=')).join('; '));
console.log('sectors not empty', customers.filter((c) => c.Sector).length);

for (const [label, rows] of [['orders', orders], ['payments', payments], ['ads', ads]]) {
  console.log(label, 'unknown CID', rows.filter((r) => !cids.has(r.CID)).map((r) => `${r.ID}:${r.CID}:${r.Customer}`).slice(0, 30),
    'count', rows.filter((r) => !cids.has(r.CID)).length);
  console.log(label, 'currencies', count(rows, (r) => cur(r.Currency)));
  console.log(label, 'bad dates', rows.filter((r) => !date(r.Date)).map((r) => `${r.ID}:${r.Date}`).slice(0, 20));
}
console.log('order tax', count(orders, (o) => o['Tax %']));
console.log('order services', count(orders, (o) => o.Service).length, 'distinct');
console.log('order responsible', count(orders, (o) => o.Responsible));
console.log('order done/paid', count(orders, (o) => o.Done + '/' + o.Paid));
console.log('dup order ids', count(orders, (o) => o.ID).filter(([, n]) => n > 1).length);
console.log('dup payment ids', count(payments, (o) => o.ID).filter(([, n]) => n > 1).length);
console.log('negative payments', payments.filter((p) => (num(p.Payment) ?? 0) <= 0).map((p) => `${p.ID}:${p.Payment}`));
console.log('expense categories', count(expenses, (e) => e.Expense + ' | ' + e.ExpenseType));
console.log('expense currencies', count(expenses, (e) => cur(e.Currency)));
console.log('ads services', count(ads, (a) => a.Service));
console.log('ads ratio', count(ads, (a) => a.Ratio).slice(0, 15));
console.log('ads responsible', count(ads, (a) => a.Responsible));
console.log('team departments', count(team, (t) => t.Department));
console.log('order date range', orders.map((o) => date(o.Date)).filter(Boolean).sort().at(0), orders.map((o) => date(o.Date)).filter(Boolean).sort().at(-1));
const sum = (rows, f) => rows.reduce((a, r) => a + (num(f(r)) || 0), 0);
for (const c of ['TRY', 'USD', 'EUR', 'GBP', 'AED']) {
  const o = orders.filter((r) => cur(r.Currency) === c), p = payments.filter((r) => cur(r.Currency) === c);
  console.log(c, 'orders TaxedTotal', sum(o, (r) => r.TaxedTotal).toFixed(2), 'PaidTotal', sum(o, (r) => r.PaidTotal).toFixed(2),
    'Remained', sum(o, (r) => r.Remained).toFixed(2), 'payments', sum(p, (r) => r.Payment).toFixed(2));
}
