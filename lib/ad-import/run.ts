// Monthly import: reads the finished month from the ad panels and fills ad_spends.
// Never overwrites an existing amount and never bills. Server only (needs the secret-key client).

import type { SupabaseClient } from '@supabase/supabase-js'
import { monthEnd, openGads, openMeta, safeMessage, type Campaign, type Panel, type PanelAccount, type Platform } from './panels'

type AccountRow = {
  platform: Platform; external_id: string; name: string; currency: string
  subscription_id: number | null; rule: 'trp' | 'all'; extra_campaigns: string[]
}
type SubRow = { id: number; currency: string; companies: { name: string }; services: { name: string } }

export type ResultAccount = {
  platform: Platform; id: string; name: string; currency: string
  counted: number; excluded: Campaign[]; hidden: number; error?: string
}
export type Result = {
  subscription_id: number; customer: string; service: string; currency: string
  /** written: saved now · exists: an amount was already there · review: a person must accept it · error: nothing saved */
  status: 'written' | 'exists' | 'review' | 'error'
  amount: number | null
  existing: number | null
  note: string | null
  accounts: ResultAccount[]
}
export type RunDetails = { results: Result[]; unmatched: ResultAccount[]; errors: string[] }

const cents = (n: number) => Math.round(n * 100) / 100

export const counts = (a: Pick<AccountRow, 'rule' | 'extra_campaigns'>, c: Campaign) =>
  a.rule === 'all' || /^\s*TRP/i.test(c.name) || a.extra_campaigns.includes(c.id)

async function eachLimited<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  const queue = [...items]
  await Promise.all(Array.from({ length: limit }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item)
  }))
}

export async function runImport(db: SupabaseClient, period: string, startedBy: string | null) {
  const end = monthEnd(period)
  const { data: run, error: startError } = await db.from('ad_import_runs')
    .insert({ period, started_by: startedBy }).select('id').single()
  if (startError) throw new Error(startError.message)

  const details: RunDetails = { results: [], unmatched: [], errors: [] }
  try {
    await collect(db, period, end, details)
  } catch (e) {
    details.errors.push(safeMessage(e))
  }
  const ok = details.errors.length === 0 && details.results.every(r => r.status !== 'error')
  const { error } = await db.from('ad_import_runs')
    .update({ finished_at: new Date().toISOString(), ok, details }).eq('id', run.id)
  if (error) throw new Error(error.message)
  return { ok, details }
}

async function collect(db: SupabaseClient, period: string, end: string, details: RunDetails) {
  const opened = await Promise.allSettled([openMeta(db, period), openGads(period)])
  const panels: { platforms: Platform[]; panel: Panel }[] = []
  opened.forEach((r, i) => {
    if (r.status === 'fulfilled') panels.push({ platforms: i ? ['google', 'microsoft'] : ['meta'], panel: r.value })
    else details.errors.push(`${i ? 'Google' : 'Meta'}: ${safeMessage(r.reason)}`)
  })
  const down = (p: Platform) => !panels.some(x => x.platforms.includes(p))

  try {
    // Accounts the app has not seen before are added without a customer, so they show up for matching.
    const seen = panels.flatMap(p => p.panel.accounts)
    if (seen.length) {
      const { error } = await db.from('ad_accounts').upsert(
        seen.map(a => ({ platform: a.platform, external_id: a.id, name: a.name, currency: a.currency })),
        { onConflict: 'platform,external_id' })
      if (error) throw new Error(error.message)
    }

    const [accounts, subs, spends, rates] = await Promise.all([
      db.from('ad_accounts').select('platform, external_id, name, currency, subscription_id, rule, extra_campaigns'),
      db.rpc('ad_import_subscriptions', { p_period: period }),
      db.from('ad_spends').select('subscription_id, spend').eq('period', period),
      db.from('exchange_rates').select('currency, rate_try, rate_date').lte('rate_date', end)
        .order('rate_date', { ascending: false }).limit(50),
    ])
    for (const r of [accounts, subs, spends, rates]) if (r.error) throw new Error(r.error.message)

    const live = new Map(seen.map(a => [`${a.platform}:${a.id}`, a]))
    const readings = new Map<string, ResultAccount>()
    const work = (accounts.data as AccountRow[]).filter(a => a.subscription_id !== null || live.has(`${a.platform}:${a.external_id}`))
    await eachLimited(work, 5, async a => {
      const key = `${a.platform}:${a.external_id}`
      const out: ResultAccount = { platform: a.platform, id: a.external_id, name: a.name, currency: a.currency, counted: 0, excluded: [], hidden: 0 }
      readings.set(key, out)
      const account = live.get(key)
      const panel = panels.find(p => p.platforms.includes(a.platform))?.panel
      if (!panel) { out.error = 'Panele bağlanılamadı'; return }
      if (!account) { out.error = 'Hesap panelde görünmüyor'; return }
      try {
        await readAccount(panel, account, a, end, out)
      } catch (e) {
        out.error = safeMessage(e)
      }
    })

    details.unmatched = (accounts.data as AccountRow[])
      .filter(a => a.subscription_id === null)
      .map(a => readings.get(`${a.platform}:${a.external_id}`))
      .filter((a): a is ResultAccount => !!a && a.counted > 0)
      .sort((a, b) => b.counted - a.counted)

    const existing = new Map((spends.data ?? []).map(s => [s.subscription_id as number, Number(s.spend)]))
    // Newest first, so the first rate of each currency is the last one on or before the month's end.
    const rateOf = (currency: string) => currency === 'TRY' ? 1
      : Number((rates.data ?? []).find(r => r.currency.trim() === currency)?.rate_try ?? NaN)

    for (const s of subs.data as SubRow[]) {
      const mine = (accounts.data as AccountRow[]).filter(a => a.subscription_id === s.id)
      if (!mine.length) continue
      // One panel being down is already reported once; no need to repeat it for every customer of it.
      if (mine.every(a => down(a.platform))) continue
      details.results.push(await settle(db, period, s, mine.map(a => readings.get(`${a.platform}:${a.external_id}`)!), existing.get(s.id) ?? null, rateOf))
    }
    details.results.sort((a, b) => a.customer.localeCompare(b.customer, 'tr') || a.service.localeCompare(b.service, 'tr'))
  } finally {
    await Promise.allSettled(panels.map(p => p.panel.close()))
  }
}

async function readAccount(panel: Panel, account: PanelAccount, row: AccountRow, end: string, out: ResultAccount) {
  const { campaigns, hidden } = await panel.month(account)
  out.hidden = hidden
  for (const c of campaigns) {
    if (counts(row, c)) out.counted += c.spend
    else out.excluded.push(c)
  }
  out.counted = cents(out.counted)
  out.excluded.sort((a, b) => b.spend - a.spend)
  // The panel must have fetched this account after the month closed, or its last days are missing.
  if (!account.updated || account.updated.slice(0, 10) <= end) throw new Error('Panelin verisi ayın tamamını kapsamıyor')
}

async function settle(
  db: SupabaseClient, period: string, s: SubRow, accounts: ResultAccount[],
  existing: number | null, rateOf: (currency: string) => number,
): Promise<Result> {
  const base = { subscription_id: s.id, customer: s.companies.name, service: s.services.name, currency: s.currency, existing, accounts }
  if (accounts.some(a => a.error)) return { ...base, status: 'error', amount: null, note: null }

  const foreign = accounts.filter(a => a.counted && a.currency !== s.currency)
  const amount = cents(accounts.reduce((sum, a) =>
    sum + (a.currency === s.currency ? a.counted : a.counted * rateOf(a.currency) / rateOf(s.currency)), 0))
  if (!Number.isFinite(amount)) return { ...base, status: 'error', amount: null, note: 'Kur bulunamadı' }
  if (existing !== null) return { ...base, status: 'exists', amount, note: null }
  if (foreign.length) {
    const note = [...new Set(foreign.map(a => a.currency))].map(c => `1 ${c} = ${(rateOf(c) / rateOf(s.currency)).toFixed(4)} ${s.currency}`).join(', ')
    return { ...base, status: 'review', amount, note }
  }
  if (amount < 0 || (amount === 0 && accounts.some(a => a.excluded.length))) {
    return { ...base, status: 'review', amount: Math.max(amount, 0), note: 'TRP ile başlayan harcama yok' }
  }

  // Someone may have typed the amount in the meantime: theirs stays.
  const { data, error } = await db.from('ad_spends')
    .upsert({ subscription_id: s.id, period, spend: amount, spend_currency: s.currency, notes: 'Panelden otomatik alındı' },
      { onConflict: 'subscription_id,period', ignoreDuplicates: true })
    .select('id')
  if (error) return { ...base, status: 'error', amount, note: safeMessage(error.message) }
  return { ...base, status: data.length ? 'written' : 'exists', amount, note: null }
}
