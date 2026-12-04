import fs from 'node:fs'
import path from 'node:path'
import { parse } from 'csv-parse/sync'
import pg from 'pg'
import { CSV_DIR, dbUrl } from './lib.mjs'

const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const directory = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? path.join(CSV_DIR, 'maaşlar')
const dry = !process.argv.includes('--apply')
const parseSalary = value => {
  const text = value.trim().replace(/^₺\s*/, '')
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(text)) return null
  return Number(text.replaceAll(',', ''))
}
const key = name => name.toLocaleLowerCase('tr').replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ')
const entries = []

for (let year = 2022; year <= 2026; year++) {
  const file = path.join(directory, `Terapi Personnel Salary 2022-2026 - ${year}.csv`)
  const rows = parse(fs.readFileSync(file, 'utf8'), { bom: true, relax_column_count: true })
  const header = rows.findIndex(row => row[1]?.trim() === 'Personel')
  const end = rows.findIndex(row => /^\s*OURSOURCE PAYMENTS/i.test(row[0] ?? ''))
  if (header < 0 || end <= header) throw new Error(`Unexpected payroll layout in ${year}`)
  const columns = rows[header]
  const positionColumn = columns.indexOf('Pozisyon')
  if (positionColumn < 0) throw new Error(`Missing payroll position column in ${year}`)
  const officialColumn = columns.indexOf('Official')
  const monthColumns = months.map((name, index) => ({ column: columns.indexOf(name), month: index + 1 }))
    .filter(({ column }) => column >= 0)
  if (monthColumns.length !== (year === 2022 ? 7 : 12)) throw new Error(`Unexpected month columns in ${year}`)
  const seen = new Set()

  for (let line = header + 1; line < end; line++) {
    const row = rows[line]
    const name = row[1]?.trim()
    const position = row[positionColumn]?.trim()
    if (!name || !position) continue
    const official = row[officialColumn]?.trim()
    for (const { column, month } of monthColumns) {
      const text = row[column]?.trim()
      if (!text || text === '-') continue
      const amount = parseSalary(text)
      if (amount === 0) continue
      if (amount === null || amount < 0) throw new Error(`Invalid amount in ${year}, row ${line + 1}, month ${month}`)
      const sourceKey = `${key(name)}:${month}`
      if (seen.has(sourceKey)) throw new Error(`Duplicate employee period in ${year}, row ${line + 1}, month ${month}`)
      seen.add(sourceKey)
      entries.push({
        employee_name: name, position, period: `${year}-${String(month).padStart(2, '0')}-01`,
        amount, insured: official === '1' ? true : official === '0' ? false : null,
        source_year: year, source_row: line + 1,
      })
    }
  }
}

const db = new pg.Client({ connectionString: dbUrl() })
await db.connect()
try {
  await db.query('begin')
  const { rows: team } = await db.query('select id, full_name from team_members')
  const byName = new Map()
  for (const member of team) {
    const name = key(member.full_name)
    byName.set(name, byName.has(name) ? null : member.id)
  }
  for (const entry of entries) entry.team_member_id = byName.get(key(entry.employee_name)) ?? null
  const inserted = await db.query(`
    insert into payroll_records (team_member_id, employee_name, position, period, currency, amount, insured, source_year, source_row)
    select team_member_id, employee_name, position, period, 'TRY', amount, insured, source_year, source_row
    from jsonb_to_recordset($1::jsonb) as row(team_member_id int, employee_name text, position text,
      period date, amount numeric, insured boolean, source_year smallint, source_row int)
    on conflict (source_year, source_row, period) do nothing
  `, [JSON.stringify(entries)])
  const { rows: check } = await db.query(`
    select count(*) as records, coalesce(sum(p.amount), 0) as total
    from payroll_records p join jsonb_to_recordset($1::jsonb) as source(source_year smallint, source_row int, period date)
      using (source_year, source_row, period)
  `, [JSON.stringify(entries)])
  const sourceCents = entries.reduce((sum, entry) => sum + Math.round(entry.amount * 100), 0)
  if (Number(check[0].records) !== entries.length || Math.round(Number(check[0].total) * 100) !== sourceCents) {
    throw new Error('Payroll reconciliation failed')
  }
  await db.query(dry ? 'rollback' : 'commit')
  console.log(JSON.stringify({ dry, records: entries.length, inserted: inserted.rowCount,
    linked: entries.filter(entry => entry.team_member_id !== null).length, total: sourceCents / 100 }))
} catch (error) {
  await db.query('rollback')
  throw error
} finally {
  await db.end()
}
