// Loads customer tax details from "Müşteriler Vergi Numaraları - Customer TaxIDs.csv".
// The sheet uses legal names ("Akdeniz Dental - Dent Akdeniz Ağız ve Diş … Ltd. Şti."), so each row is
// matched to a customer by name words. Usage: node scripts/import/tax.mjs [--apply]
// Without --apply it only prints the matches. MANUAL fixes the ones the words cannot decide.
import fs from 'node:fs'
import pg from 'pg'
import { parse } from 'csv-parse/sync'
import { CSV_DIR, dbUrl } from './lib.mjs'

const FILE = `${CSV_DIR}/Müşteriler Vergi Numaraları - Customer TaxIDs.csv`
const apply = process.argv.includes('--apply')

// sheet row (Firma, as written) → customer name in the app, or null to skip
export const MANUAL = JSON.parse(fs.readFileSync(new URL('./tax-manual.json', import.meta.url), 'utf8'))

const GENERIC = new Set(('ağız ve diş sağlığı sagligi hizmetleri hiz hizm hizmet hizmeti san sanayi tic ticaret ltd şti sti a.ş aş as a.s limited şirketi sirketi anonim ' +
  'özel ozel sağlık saglik turizm turizmi medikal med tur polikliniği poliklinik polk inş inşaat ithalat ihracat dental dent clinic klinik kliniği ' +
  'diş dis group grup the and of tic. ltd. şti. a.ş. company yeni lab ve dr dt op prof doç hastanesi hospital estetik center merkezi').split(/\s+/))
const norm = s => s.toLocaleLowerCase('tr').replace(/[.,()/"'’&+-]/g, ' ').replace(/\s+/g, ' ').trim()
const words = s => norm(s).split(' ').filter(w => w.length > 2 && !GENERIC.has(w))

const rows = parse(fs.readFileSync(FILE, 'utf8'), { columns: true, skip_empty_lines: true, relax_column_count: true })
  .filter(r => r.Firma?.trim())

const c = new pg.Client({ connectionString: dbUrl() })
await c.connect()
const companies = (await c.query('select id, name, legal_name, tax_number from companies')).rows
const byName = new Map(companies.map(x => [norm(x.name), x]))

const results = []
for (const r of rows) {
  const firm = r.Firma.trim()
  let company = null, how = ''
  if (firm in MANUAL) {
    company = MANUAL[firm] === null ? null : byName.get(norm(MANUAL[firm]))
    how = MANUAL[firm] === null ? 'skip' : (company ? 'manual' : 'manual-missing')
  } else {
    const fw = new Set(words(firm))
    let best = null, bestScore = 0, second = 0
    for (const co of companies) {
      const cw = words(co.name)
      if (cw.length === 0) continue
      const hit = cw.filter(w => fw.has(w)).length
      const score = hit / cw.length + (hit ? hit * 0.01 : 0)
      if (score > bestScore) { second = bestScore; bestScore = score; best = co } else if (score > second) second = score
    }
    if (best && bestScore >= 0.99 && bestScore - second > 0.001) { company = best; how = 'words' }
    else how = best && bestScore >= 0.5 ? `unsure:${best.name}` : 'none'
  }
  results.push({ firm, company, how, r })
}

const show = results.map(x => ({ how: x.how, sheet: x.firm.slice(0, 60), customer: x.company?.name ?? '' }))
console.table(show.filter(x => !['words', 'manual'].includes(x.how)))
console.log('matched by words:'); console.table(show.filter(x => x.how === 'words'))
console.log(JSON.stringify({ rows: rows.length, words: show.filter(x => x.how === 'words').length, manual: show.filter(x => x.how === 'manual').length,
  open: show.filter(x => !['words', 'manual', 'skip'].includes(x.how)).length }))

if (apply) {
  const bool = v => String(v).trim().toUpperCase() === 'TRUE'
  const used = new Map()
  await c.query('begin')
  for (const x of results.filter(x => x.company)) {
    if (used.has(x.company.id)) { console.log(`second row for ${x.company.name} skipped: ${x.firm}`); continue }
    used.set(x.company.id, x.firm)
    await c.query(`update companies set legal_name = $2, tax_number = nullif($3, ''), tax_office = nullif($4, ''),
                     address = nullif($5, ''), e_invoice = $6, e_archive = $7 where id = $1`,
      [x.company.id, x.firm.replace(/\s+/g, ' '), x.r['Vergi No']?.trim(), x.r.VD?.trim(), x.r.Adres?.replace(/\s+/g, ' ').trim(),
       bool(x.r['E-Fatura']), bool(x.r['E-Arşiv'])])
  }
  await c.query('commit')
  console.log(`saved ${used.size} customers`)
}
await c.end()
