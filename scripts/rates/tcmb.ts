// Loads TCMB rates into exchange_rates for a range of days (re-runnable).
// Usage: node scripts/rates/tcmb.ts 2025-01-01 [2026-12-02]
import pg from 'pg'
import { fetchTcmb, type Rate } from '../../lib/tcmb.ts'
import { dbUrl } from '../import/lib.mjs'

const from = process.argv[2]
const to = process.argv[3] ?? new Date().toLocaleDateString('sv-SE')
if (!from) throw new Error('usage: node scripts/rates/tcmb.ts FROM [TO]')

const days: string[] = []
for (let d = new Date(from + 'T12:00:00Z'); d <= new Date(to + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
  const wd = d.getUTCDay()
  if (wd !== 0 && wd !== 6) days.push(d.toISOString().slice(0, 10))
}

const rates: Rate[] = []
let empty = 0
for (const day of days) {
  const r = await fetchTcmb(day)
  if (r.length === 0) empty++
  rates.push(...r)
  await new Promise(res => setTimeout(res, 150)) // be gentle with TCMB
}

const c = new pg.Client({ connectionString: dbUrl() })
await c.connect()
try {
  await c.query('begin')
  for (const r of rates) {
    await c.query(
      `insert into exchange_rates (rate_date, currency, rate_try) values ($1, $2, $3)
       on conflict (rate_date, currency) do update set rate_try = excluded.rate_try`,
      [r.rate_date, r.currency, r.rate_try])
  }
  await c.query('commit')
} catch (e) { await c.query('rollback'); throw e } finally { await c.end() }
console.log(JSON.stringify({ businessDays: days.length, holidays: empty, ratesSaved: rates.length }))
