// Reads the Central Bank of Turkey (TCMB) daily rate file.
// Used by the app (api/rates) and by scripts/rates/tcmb.ts for back-filling.
//
// We store TCMB "döviz alış" (ForexBuying): 1 unit of currency = rate TRY.
// TCMB publishes on business days only; on other days the last earlier rate is used.

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF'] as const

export type Rate = { rate_date: string; currency: string; rate_try: number }

const BASE = 'https://www.tcmb.gov.tr/kurlar'

/** 'YYYY-MM-DD' → the archive URL for that day, or today.xml when no date is given. */
export function tcmbUrl(day?: string) {
  if (!day) return `${BASE}/today.xml`
  const [y, m, d] = day.split('-')
  return `${BASE}/${y}${m}/${d}${m}${y}.xml`
}

/** Parses a TCMB XML file. Returns [] for a non-business day (the archive answers 404). */
export function parseTcmb(xml: string): Rate[] {
  const head = /Tarih="(\d{2})\.(\d{2})\.(\d{4})"/.exec(xml)
  if (!head) return []
  const rate_date = `${head[3]}-${head[2]}-${head[1]}`
  const out: Rate[] = []
  for (const block of xml.split('<Currency ').slice(1)) {
    const code = /CurrencyCode="([A-Z]{3})"/.exec(block)?.[1]
    if (!code || !(CURRENCIES as readonly string[]).includes(code)) continue
    const unit = Number(/<Unit>([\d.]+)<\/Unit>/.exec(block)?.[1] ?? 1) || 1
    const pick = (tag: string) => {
      const v = new RegExp(`<${tag}>([\\d.]+)</${tag}>`).exec(block)?.[1]
      return v ? Number(v) : NaN
    }
    let value = pick('ForexBuying')
    if (!Number.isFinite(value)) value = pick('ForexSelling')
    if (!Number.isFinite(value)) continue
    out.push({ rate_date, currency: code, rate_try: Math.round((value / unit) * 1e6) / 1e6 })
  }
  return out
}

/** Downloads and parses one day (or today). Missing days give []. */
export async function fetchTcmb(day?: string): Promise<Rate[]> {
  const res = await fetch(tcmbUrl(day), { headers: { 'User-Agent': 'terapi-app' }, cache: 'no-store' })
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`TCMB ${res.status}`)
  return parseTcmb(await res.text())
}
