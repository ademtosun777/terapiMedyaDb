// Number, money and month formatting used across the screens.
// Money is written the Turkish way (1.234,56) in both languages, as in Bondlio.

import type { Lang } from '@/lib/i18n'

const nf = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf0 = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })

export const SYMBOL: Record<string, string> = {
  TRY: '₺', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', CAD: 'C$', AUD: 'A$', CHF: 'Fr ',
}

export function money(v: number | string | null | undefined, currency = 'TRY', decimals = true) {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  return (SYMBOL[currency] ?? currency + ' ') + (decimals ? nf : nf0).format(n)
}

export function payrollMoney(v: number | string | null | undefined, currency: string) {
  if (v === null || v === undefined || v === '') return '—'
  return money(Math.round(Number(v)), currency, false)
}

export function num(v: number | string | null | undefined) {
  if (v === null || v === undefined || v === '') return '—'
  return nf.format(Number(v))
}

/** Parses what people type: "12.500,50", "12500.5", "12 500". Returns null for empty input. */
export function parseAmount(s: string): number | null {
  const t = s.trim().replace(/\s/g, '')
  if (!t) return null
  let clean = t
  if (t.includes(',')) clean = t.replace(/\./g, '').replace(',', '.')
  else if ((t.match(/\./g) ?? []).length > 1) clean = t.replace(/\./g, '')
  const n = Number(clean)
  return Number.isFinite(n) ? n : NaN
}

/** Payroll uses Turkish grouping, so a value like "1.400" is 1400. */
export function parsePayrollAmount(value: string): number | null {
  const text = value.trim().replace(/\s/g, '')
  return /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+$/.test(text)
    ? Number(text.replace(/\./g, ''))
    : parseAmount(text)
}

const MONTHS = {
  tr: ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}

/** '2026-11-01' → 'Kasım 2026' / 'November 2026' */
export function monthLabel(period: string, lang: Lang = 'tr') {
  const [y, m] = period.split('-').map(Number)
  return `${MONTHS[lang][m - 1]} ${y}`
}

/** First day of the month, as 'YYYY-MM-01'. offset -1 = previous month. */
export function periodOf(d = new Date(), offset = 0) {
  const x = new Date(d.getFullYear(), d.getMonth() + offset, 1)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-01`
}

export function shiftPeriod(period: string, offset: number) {
  const [y, m] = period.split('-').map(Number)
  return periodOf(new Date(y, m - 1, 1), offset)
}

const INVOICE: Record<string, [string, string]> = {
  faturali: ['Faturalı %20', 'Invoiced 20%'],
  tevkifatli: ['Tevkifatlı %14', 'Withholding 14%'],
  ihracat: ['Faturalı %0 · Yurt dışı', 'Invoiced 0% · Abroad'],
  faturasiz: ['Faturasız', 'No invoice'],
}
export const invoiceLabel = (type: string, lang: Lang) => INVOICE[type]?.[lang === 'en' ? 1 : 0] ?? type

const ROLES: Record<string, [string, string]> = {
  admin: ['Admin', 'Admin'], muhasebe: ['Muhasebe', 'Accounting'], reklamci: ['Reklam Yöneticisi', 'Ad manager'], user: ['Kullanıcı', 'User'],
}
export const ROLE_KEYS = Object.keys(ROLES)
export const roleLabel = (role: string, lang: Lang) => ROLES[role]?.[lang === 'en' ? 1 : 0] ?? role

/** Role colours, like Bondlio's header badge. */
export const ROLE_COLOR: Record<string, string> = {
  admin: 'var(--brand)', muhasebe: '#0EA5E9', reklamci: '#8B5CF6', user: 'var(--muted)',
}

/** Per-page pastel tints (menu hover, table headers), Bondlio style. */
export const TINT = {
  dashboard: 'color-mix(in srgb, #fde7dc var(--tm), transparent)',
  customers: 'color-mix(in srgb, #f7ede4 var(--tm), transparent)',
  orders: 'color-mix(in srgb, #d9d3f1 var(--tm), transparent)',
  payments: 'color-mix(in srgb, #caf3dd var(--tm), transparent)',
  ads: 'color-mix(in srgb, #E8F0FE var(--tm), transparent)',
  billing: 'color-mix(in srgb, #e9fdfd var(--tm), transparent)',
  expenses: 'color-mix(in srgb, #ffccd3 var(--tm), transparent)',
  accounts: 'color-mix(in srgb, #fdf1c7 var(--tm), transparent)',
  definitions: 'color-mix(in srgb, #e8eefb var(--tm), transparent)',
  users: 'color-mix(in srgb, #ede3f7 var(--tm), transparent)',
  team: 'color-mix(in srgb, #fbdcc8 var(--tm), transparent)',
  profile: 'color-mix(in srgb, #f7ede4 var(--tm), transparent)',
}
