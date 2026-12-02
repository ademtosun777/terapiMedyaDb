// Full backup of every public table (rows as JSON) before risky changes.
// Usage: node scripts/db/backup.mjs  → backups/<timestamp>/<table>.json  (backups/ is git-ignored)
import fs from 'node:fs'
import pg from 'pg'
import { dbUrl } from '../import/lib.mjs'

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
const dir = new URL(`../../backups/${stamp}/`, import.meta.url)
fs.mkdirSync(dir, { recursive: true })
const c = new pg.Client({ connectionString: dbUrl() })
await c.connect()
const tables = (await c.query(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).rows.map(r => r.table_name)
const counts = {}
for (const t of tables) {
  const { rows } = await c.query(`select * from "${t}"`)
  fs.writeFileSync(new URL(`${t}.json`, dir), JSON.stringify(rows))
  counts[t] = rows.length
}
const auth = (await c.query(`select id, email, created_at from auth.users`)).rows
fs.writeFileSync(new URL('auth_users.json', dir), JSON.stringify(auth))
await c.end()
console.log(JSON.stringify({ folder: `backups/${stamp}`, tables: tables.length, rows: Object.values(counts).reduce((a, b) => a + b, 0), counts }))
