// Runs one SQL query against the database in .env.local and prints the rows. Usage: node scripts/db/q.mjs "select 1"
import pg from 'pg';
import { dbUrl } from '../import/lib.mjs';
const c = new pg.Client({ connectionString: dbUrl() });
await c.connect();
try {
  const r = await c.query(process.argv[2]);
  for (const res of [].concat(r)) console.table(res.rows);
} finally { await c.end(); }
