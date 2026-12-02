// Applies one migration file in a single transaction.
// Usage: node scripts/db/migrate.mjs supabase/migrations/0004_app.sql [--dry] ["check query"]
//   --dry rolls back at the end; an optional check query runs after the migration.
import fs from 'node:fs';
import pg from 'pg';
import { dbUrl } from '../import/lib.mjs';

const [file, ...rest] = process.argv.slice(2);
const dry = rest.includes('--dry');
const checks = rest.filter(a => a !== '--dry');
const c = new pg.Client({ connectionString: dbUrl() });
await c.connect();
try {
  await c.query('begin');
  await c.query(fs.readFileSync(file, 'utf8'));
  for (const q of checks) console.table((await c.query(q)).rows);
  await c.query(dry ? 'rollback' : 'commit');
  // New tables are invisible to the API until PostgREST reloads its schema cache.
  if (!dry) await c.query(`notify pgrst, 'reload schema'`);
  console.log(dry ? 'OK - rolled back (dry run)' : 'COMMITTED');
} catch (e) {
  await c.query('rollback');
  console.error('FAILED - rolled back:', e.message);
  process.exitCode = 1;
} finally { await c.end(); }
