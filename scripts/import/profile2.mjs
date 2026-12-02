// Second look: payment coverage per year, paid flags, name variants. Reads only.
import { readSheet, num, date, cur, nameKey } from './lib.mjs';

const c = readSheet('Customers'), o = readSheet('Orders'), p = readSheet('Payments');
for (const k of ['waha', 'idea', 'akdeniz', 'bondlio'])
  console.log(k, c.filter((x) => nameKey(x.Company + x.Customer).includes(k)).map((x) => `${x.ID}:${x.Company}|${x.Customer}`));

const pd = p.map((x) => date(x.Date)).filter(Boolean).sort();
console.log('payments range', pd[0], pd.at(-1));

const byY = {}, pY = {};
for (const x of o) {
  if (cur(x.Currency) !== 'TRY') continue;
  const y = (date(x.Date) || '').slice(0, 4);
  byY[y] ??= { tot: 0, paid: 0 };
  byY[y].tot += num(x.TaxedTotal) || 0; byY[y].paid += num(x.PaidTotal) || 0;
}
for (const x of p) if (cur(x.Currency) === 'TRY') { const y = (date(x.Date) || '').slice(0, 4); pY[y] = (pY[y] || 0) + (num(x.Payment) || 0); }
for (const y of Object.keys(byY).sort())
  console.log(y, 'orders', Math.round(byY[y].tot), 'paid flag', Math.round(byY[y].paid), 'payments', Math.round(pY[y] || 0));

console.log('Paid TRUE but PaidTotal != total', o.filter((x) => x.Paid === 'TRUE' && Math.abs((num(x.PaidTotal) || 0) - (num(x.TaxedTotal) || 0)) > 0.01).length);
console.log('Paid FALSE but PaidTotal > 0', o.filter((x) => x.Paid === 'FALSE' && (num(x.PaidTotal) || 0) > 0).length);

const cm = new Map(c.map((x) => [x.ID, x.Company]));
const v = new Map();
for (const x of o) if (cm.has(x.CID) && x.CCompany !== cm.get(x.CID)) { const k = `${x.CID}:${cm.get(x.CID)} <> ${x.CCompany}`; v.set(k, (v.get(k) || 0) + 1); }
console.log('order company text differs', [...v].slice(0, 15));

const d = new Map();
for (const x of o) d.set(x.ID, [...(d.get(x.ID) || []), `${x.Date} ${x.CCompany} ${x.Service} ${x.TaxedTotal}`]);
console.log('dup order ids', [...d].filter(([, l]) => l.length > 1));
const dp = new Map();
for (const x of p) dp.set(x.ID, [...(dp.get(x.ID) || []), `${x.Date} ${x.CCompany} ${x.Payment}`]);
console.log('dup payment ids', [...dp].filter(([, l]) => l.length > 1));
console.log('payment 1348', p.filter((x) => x.ID === '1348'));
console.log('18% date range', o.filter((x) => x['Tax %'] === '18%').map((x) => date(x.Date)).sort().filter((_, i, a) => i === 0 || i === a.length - 1));
console.log('14% date range', o.filter((x) => x['Tax %'].startsWith('14')).map((x) => date(x.Date)).sort().filter((_, i, a) => i === 0 || i === a.length - 1));
