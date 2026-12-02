// Shared helpers for reading the terapi_db CSV exports.
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';

export const CSV_DIR = process.env.TERAPI_CSV_DIR || 'C:/Users/adem_/Desktop/terapi db';

// Reads a sheet. The sheets have a form area on top that repeats the header row,
// so data starts after the LAST row whose first cell equals `firstHeader`.
export function readSheet(name, firstHeader = 'ID') {
  const file = path.join(CSV_DIR, `terapi_db_lightweight - ${name}.csv`);
  const rows = parse(fs.readFileSync(file, 'utf8'), { relax_column_count: true, bom: true });
  let h = -1;
  rows.forEach((r, i) => { if ((r[0] || '').trim() === firstHeader) h = i; });
  if (h < 0) throw new Error(`${name}: header "${firstHeader}" not found`);
  const header = rows[h].map((c) => c.trim());
  return rows.slice(h + 1)
    .filter((r) => r.some((c) => (c || '').trim() !== ''))
    .map((r, i) => {
      const o = { _line: h + i + 2 };
      header.forEach((k, j) => { if (k && !(k in o)) o[k] = (r[j] ?? '').trim(); });
      return o;
    });
}

// "1.234.567,89" -> 1234567.89 ; "₺7.500,00" -> 7500 ; "" -> null
export function num(s) {
  if (s == null) return null;
  const t = String(s).replace(/[^\d,.\-]/g, '');
  if (t === '' || t === '-') return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// "8,50%" -> 0.085 ; "10%" -> 0.10 ; "-%" or "" -> null
export function pct(s) {
  const n = num(s);
  return n == null ? null : Math.round(n * 1e6) / 1e8;
}

// "31.12.2025" -> "2025-12-31" ; anything else -> null
export function date(s) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec((s || '').trim());
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

// "₺ TRY" -> "TRY", "≈ AED" -> "AED"
export function cur(s) {
  const m = /([A-Z]{3})\s*$/.exec((s || '').trim());
  return m ? m[1] : null;
}

export const bool = (s) => (s || '').trim().toUpperCase() === 'TRUE';

// Name key for spotting the same company written differently.
export function nameKey(s) {
  return (s || '')
    .toLocaleLowerCase('tr')
    .replace(/İ/g, 'i').replace(/ı/g, 'i').replace(/i̇/g, 'i')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(clinic|klinik|klinigi|dental|dis|center|centre|merkezi|ltd|sti|a\.?s)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');
}

export function dbUrl() {
  const env = fs.readFileSync(new URL('../../.env.local', import.meta.url), 'utf8');
  const m = /^SUPABASE_DB_URL=(.*)$/m.exec(env);
  if (!m) throw new Error('SUPABASE_DB_URL missing in .env.local');
  return m[1].trim();
}
