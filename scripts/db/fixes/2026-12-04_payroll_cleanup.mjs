import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { dbUrl } from '../../import/lib.mjs'

const snapshotPath = process.argv[2]
if (!snapshotPath) throw new Error('Pass the directory containing the pre-plan payroll backup.')
const snapshot = JSON.parse(fs.readFileSync(path.join(snapshotPath, 'payroll_records.json'), 'utf8'))
const november = snapshot.filter(row => [2899, 3202].includes(Number(row.id)))
if (november.length !== 2 || november.some(row => row.source_year !== 2026)) {
  throw new Error('The November archive rows are missing from the backup.')
}

const names = [
  { id: 16, name: 'Ceren Ersöz (Beşikçi)', ids: [16], aliases: ['Ceren Ersöz', 'Ceren Beşikçi (Ersöz)', 'Ceren Ersöz (Beşikçi)'] },
  { id: 57, name: 'M.Emin Ayçiçek', ids: [57], aliases: ['Emn MoonFlower', 'M.Emin Ayçiçek'] },
  { id: 23, name: 'Ersoy Çökelez', ids: [23], aliases: ['Ersoy Bey', 'Ersoy Çökelez'] },
  { id: 72, name: 'Grapi Medya', ids: [72, 70], aliases: ['Ali Sutekin', 'İlser Ormancı', 'Grapi Medya'] },
  { id: 30, name: 'Gizem Yaşartürk Yeğen', ids: [30], aliases: ['Gizem Yeğen', 'Gizem Yaşartürk Yeğen'] },
  { id: 56, name: 'Halil İbrahim Bapun', ids: [56], aliases: ['Halil İbrahim Bapun', 'Halil İbrahim'] },
  { id: 123, name: 'R.Tolga İnce', ids: [123], aliases: ['R. Tolga İncekoca', 'R.Tolga İnce'] },
]
const dry = !process.argv.includes('--apply')
const db = new pg.Client({ connectionString: dbUrl() })
await db.connect()
try {
  await db.query('begin')
  await db.query(`
    select pg_advisory_xact_lock(164823, date '2026-11-01' - date '2000-01-01'),
           pg_advisory_xact_lock(164823, date '2026-12-01' - date '2000-01-01')
  `)
  const locked = await db.query(`
    select id from payroll_records where period = '2026-12-01'
       or (period = '2026-11-01' and id = any(array[2899,3202]::bigint[]))
    for update
  `)
  if (locked.rowCount) {
    const paid = await db.query('select 1 from payroll_payments where payroll_id = any($1::bigint[]) limit 1', [locked.rows.map(row => row.id)])
    if (paid.rowCount) throw new Error('A targeted payroll record has a payment. Cleanup aborted.')
  }
  const december = await db.query("delete from payroll_records where period = '2026-12-01'")
  const restored = await db.query(`
    update payroll_records p set amount = b.amount, insured = b.insured,
      bank_amount = b.bank_amount, cash_amount = b.cash_amount, bonus_amount = b.bonus_amount,
      currency = b.currency, payment_method = null, official_amount = 0, sgk_cost = 0
    from jsonb_to_recordset($1::jsonb) as b(id bigint, amount numeric, insured boolean,
      bank_amount numeric, cash_amount numeric, bonus_amount numeric, currency char(3))
    where p.id = b.id and p.period = '2026-11-01' and p.source_year = 2026 and p.payment_method is not null
  `, [JSON.stringify(november)])
  const merged = []
  for (const entry of names) {
    const member = await db.query('update team_members set payroll_name = $1 where id = $2', [entry.name, entry.id])
    if (member.rowCount !== 1) throw new Error('Canonical payroll member not found.')
    const records = await db.query(`
      update payroll_records set team_member_id = $1, employee_name = $2
      where (team_member_id = any($3::int[]) or employee_name = any($4::text[]))
        and (team_member_id, employee_name) is distinct from ($1::int, $2::text)
    `, [entry.id, entry.name, entry.ids, entry.aliases])
    const overlap = await db.query(`
      select period, currency from payroll_records where team_member_id = $1
      group by period, currency having count(*) > 1
    `, [entry.id])
    if (overlap.rowCount) throw new Error(`Overlapping salary records for ${entry.name}; cleanup aborted.`)
    merged.push({ name: entry.name, records: records.rowCount })
  }
  await db.query('update team_members set payroll_alias_of = 72 where id = 70')
  await db.query(dry ? 'rollback' : 'commit')
  console.log(JSON.stringify({ dry, decemberDeleted: december.rowCount, novemberRestored: restored.rowCount, merged }))
} catch (error) {
  await db.query('rollback')
  throw error
} finally { await db.end() }
