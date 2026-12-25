'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Check, Download, Link2, Loader2, Search } from 'lucide-react'
import type { Result, ResultAccount, RunDetails } from '@/lib/ad-import/run'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { useLang } from '@/lib/i18n'
import { TINT, money, monthLabel, shiftPeriod } from '@/lib/format'
import { PageTitle } from '@/components/PageTitle'
import { FilterSelect } from '@/components/FilterSelect'
import { Badge, Button, Card, Empty, Notice, PageHeader, PeriodPicker, THead, field, th } from '@/components/ui'

type Account = {
  platform: 'meta' | 'google' | 'microsoft'; external_id: string; name: string; currency: string
  subscription_id: number | null; rule: 'trp' | 'all'; extra_campaigns: string[]
}
type Run = { started_at: string; finished_at: string | null; started_by: string | null; ok: boolean | null; details: RunDetails | null }
type Service = { id: number; status: string; companies: { name: string }; services: { name: string } }

const PLATFORM = { meta: 'Meta', google: 'Google', microsoft: 'Bing' }
const keyOf = (a: { platform: string; external_id: string }) => `${a.platform}:${a.external_id}`
const lastMonth = () => shiftPeriod(`${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 7)}-01`, -1)

/** Monthly ad spend import: connection, last result and which ad account belongs to which customer. */
export default function AdImportPage() {
  const { me } = useMe()
  const { tx, lang } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const finance = canFinance(me?.role)

  const [period, setPeriod] = useState(lastMonth)
  const [panels, setPanels] = useState<{ meta: boolean; google: boolean } | null>(null)
  const [run, setRun] = useState<Run | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [services, setServices] = useState<Service[]>([])
  const [spends, setSpends] = useState<Map<number, { spend: number; locked: boolean }>>(new Map())
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [show, setShow] = useState<'' | 'matched' | 'unmatched'>('')
  const [back] = useState(() => typeof window === 'undefined' ? null : new URLSearchParams(window.location.search))

  const load = useCallback(async () => {
    const [status, runs, acc, subs, sp] = await Promise.all([
      fetch('/api/ad-import').then(r => r.ok ? r.json() : null).catch(() => null),
      supabase.from('ad_import_runs').select('started_at, finished_at, started_by, ok, details').eq('period', period).order('id', { ascending: false }).limit(1),
      supabase.from('ad_accounts').select('platform, external_id, name, currency, subscription_id, rule, extra_campaigns').order('name'),
      supabase.from('subscriptions').select('id, status, companies(name), services!inner(name, kind)').eq('services.kind', 'ads'),
      supabase.from('ad_spends').select('subscription_id, spend, locked').eq('period', period),
    ])
    const failed = runs.error ?? acc.error ?? subs.error ?? sp.error
    setLoading(false)
    if (failed) { setError(failed.message); return }
    setPanels(status)
    setRun((runs.data?.[0] as Run | undefined) ?? null)
    setAccounts(acc.data as Account[])
    setServices((subs.data as unknown as Service[]).sort((a, b) => a.companies.name.localeCompare(b.companies.name, 'tr')))
    setSpends(new Map(sp.data!.map(s => [s.subscription_id, { spend: Number(s.spend), locked: s.locked }])))
  }, [supabase, period])

  useEffect(() => {
    if (!finance) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the requests finish
    load()
  }, [finance, load])

  async function start() {
    setBusy('run')
    setError('')
    const res = await fetch('/api/ad-import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ period }),
    }).catch(() => null)
    if (!res?.ok) setError((await res?.json().catch(() => null))?.error ?? tx('Aktarım çalışmadı.', 'The import did not run.'))
    await load()
    setBusy(null)
  }

  async function accept(r: Result) {
    setBusy(`r${r.subscription_id}`)
    setError('')
    const { error } = await supabase.from('ad_spends').upsert(
      { subscription_id: r.subscription_id, period, spend: r.amount, spend_currency: r.currency }, { onConflict: 'subscription_id,period' })
    if (error) setError(error.message)
    else await load()
    setBusy(null)
  }

  async function change(a: Account, patch: Partial<Account>) {
    setBusy(keyOf(a))
    setError('')
    const { data, error } = await supabase.from('ad_accounts').update(patch)
      .eq('platform', a.platform).eq('external_id', a.external_id).select('external_id')
    if (error || !data.length) setError(error?.message ?? tx('Kaydedilemedi.', 'Could not be saved.'))
    else setAccounts(list => list.map(x => keyOf(x) === keyOf(a) ? { ...x, ...patch } : x))
    setBusy(null)
  }

  /** Counts one non-TRP campaign (or stops counting it) from the next import on. */
  function toggleCampaign(r: ResultAccount, id: string) {
    const a = accounts.find(x => x.platform === r.platform && x.external_id === r.id)
    if (!a) return
    change(a, { extra_campaigns: a.extra_campaigns.includes(id) ? a.extra_campaigns.filter(x => x !== id) : [...a.extra_campaigns, id] })
  }

  if (me && !finance) return <Notice tone="red">{tx('Bu sayfa admin ve muhasebe içindir.', 'This page is for admin and accounting.')}</Notice>

  const d = run?.details
  const needle = search.toLocaleLowerCase('tr').trim()
  const serviceName = (id: number | null) => {
    const s = services.find(x => x.id === id)
    return s ? `${s.companies.name} · ${s.services.name}` : ''
  }
  const visible = accounts.filter(a =>
    (!show || (show === 'matched') === (a.subscription_id !== null)) &&
    (!needle || `${a.name} ${a.external_id} ${serviceName(a.subscription_id)}`.toLocaleLowerCase('tr').includes(needle)))
  const finished = period <= lastMonth()

  const stateOf = (r: Result) => {
    const now = spends.get(r.subscription_id)
    if (r.status === 'error') return <Badge tone="red">{tx('Hata', 'Error')}</Badge>
    if (now && r.amount !== null && Math.abs(now.spend - r.amount) < 0.01) return <Badge tone="green">{tx('Kayıtlı', 'Saved')}</Badge>
    if (now) return <Badge>{tx('Elle girilmiş', 'Entered by hand')}</Badge>
    return <Badge tone="amber">{tx('Onay bekliyor', 'Needs approval')}</Badge>
  }

  return (
    <>
      <PageTitle>{tx('Reklam Aktarımı', 'Ad Spend Import')}</PageTitle>
      <PageHeader title={tx('Reklam Aktarımı', 'Ad Spend Import')}
        subtitle={tx('Her ayın 1’inde 08:00’de biten ayın harcaması panellerden gelir. Girilmiş tutara dokunulmaz.', 'On the 1st of each month at 08:00 the finished month’s spend comes from the panels. Entered amounts are left alone.')}
        filter={<PeriodPicker value={period} onChange={p => { setLoading(true); setPeriod(p) }} />}>
        <Link href="/reklam" title={tx('Reklam Yönetim', 'Ad Management')} aria-label={tx('Reklam Yönetim', 'Ad Management')}
          className="inline-flex rounded-xl border border-line bg-white p-2.5 text-ink hover:bg-bg"><ArrowLeft size={14} /></Link>
        <Button className="!px-3 !py-1.5 !text-xs" disabled={!!busy || loading || !finished || !panels || (!panels.meta && !panels.google)} onClick={start}>
          <span className="inline-flex items-center gap-1.5">
            {busy === 'run' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{tx('Şimdi al', 'Import now')}
          </span>
        </Button>
      </PageHeader>

      <div className="space-y-3">
        {error && <Notice tone="red">{error}</Notice>}
        {back?.get('hata') && <Notice tone="red">{back.get('hata') === 'yetki'
          ? tx('Meta panelini yalnızca admin bağlayabilir.', 'Only an admin can connect the Meta panel.')
          : tx('Meta paneli bağlanamadı. Yeniden dene.', 'The Meta panel could not be connected. Try again.')}</Notice>}
        {back?.get('baglandi') && panels?.meta && <Notice tone="green">{tx('Meta paneli bağlandı.', 'The Meta panel is connected.')}</Notice>}

        <Card className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-sm">
          <span className="inline-flex items-center gap-2">Meta
            {panels?.meta ? <Badge tone="green">{tx('Bağlı', 'Connected')}</Badge> : <Badge tone="red">{tx('Bağlı değil', 'Not connected')}</Badge>}
            {/* A full page load on purpose: this address sends the browser on to the panel. */}
            {me?.role === 'admin' && panels && <a href="/api/ad-import/connect"
              className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs hover:bg-bg">
              <Link2 size={13} />{panels.meta ? tx('Yeniden bağla', 'Reconnect') : tx('Meta panelini bağla', 'Connect the Meta panel')}</a>}
          </span>
          <span className="inline-flex items-center gap-2">Google + Bing
            {panels?.google ? <Badge tone="green">{tx('Bağlı', 'Connected')}</Badge> : <Badge tone="red">{tx('Anahtar girilmemiş', 'Key missing')}</Badge>}
          </span>
          {run && <span className="ml-auto text-xs text-muted">
            {run.started_by ? tx('Elle', 'By hand') : tx('Otomatik', 'Automatic')} · {new Date(run.started_at).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })}
          </span>}
        </Card>

        {d?.errors.map(e => <Notice key={e} tone="red">{e}</Notice>)}
        {run && !run.finished_at && <Notice>{tx('Bu aktarım yarım kalmış. Yeniden alabilirsin.', 'This import did not finish. You can run it again.')}</Notice>}

        <Card className="overflow-x-auto" title={monthLabel(period, lang)} tint={TINT.ads}>
          {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : !d?.results.length ? <Empty>{tx('Bu ay için aktarım yok.', 'No import for this month.')}</Empty> : (
            <table className="w-full min-w-[820px] text-sm">
              <THead tint={TINT.ads}>
                <th className={th}>{tx('Müşteri', 'Customer')}</th>
                <th className={th}>{tx('Reklam hesapları', 'Ad accounts')}</th>
                <th className={`${th} !text-right`}>{tx('Panel', 'Panel')}</th>
                <th className={`${th} !text-right`}>{tx('Kayıtlı', 'Saved')}</th>
                <th className={th}>{tx('Durum', 'Status')}</th>
                <th className="w-10" />
              </THead>
              <tbody>{d.results.map(r => {
                const now = spends.get(r.subscription_id)
                const differs = r.amount !== null && r.status !== 'error' && !now?.locked && (!now || Math.abs(now.spend - r.amount) >= 0.01)
                return <tr key={r.subscription_id} className="border-t border-hairline align-top">
                  <td className="px-3 py-2">{r.customer}<p className="text-xs text-muted">{r.service}</p></td>
                  <td className="px-3 py-2">{r.accounts.filter(a => a.counted || a.excluded.length || a.error || a.hidden).map(a => <AccountLine key={a.platform + a.id} a={a}
                    extras={accounts.find(x => x.platform === a.platform && x.external_id === a.id)?.extra_campaigns ?? []}
                    disabled={!!busy} onToggle={id => toggleCampaign(a, id)} />)}
                    {r.note && <p className="text-xs text-muted">{r.note}</p>}
                  </td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{money(r.amount, r.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{now ? money(now.spend, r.currency) : '—'}</td>
                  <td className="px-3 py-2">{stateOf(r)}</td>
                  <td className="px-2 py-1.5 text-right">{differs && <button type="button" disabled={!!busy} onClick={() => accept(r)}
                    title={tx('Panel tutarını kaydet', 'Save the panel amount')} aria-label={tx(`${r.customer}: panel tutarını kaydet`, `${r.customer}: save the panel amount`)}
                    className="inline-flex rounded-lg p-2 text-muted hover:bg-bg hover:text-brand disabled:opacity-50">
                    {busy === `r${r.subscription_id}` ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}</button>}</td>
                </tr>
              })}</tbody>
            </table>
          )}
        </Card>

        {!!d?.unmatched.length && <Card title={tx('Müşterisi seçilmemiş harcamalar', 'Spend with no customer chosen')} tint={TINT.ads}>
          <ul className="divide-y divide-hairline text-sm">{d.unmatched.map(a => <li key={a.platform + a.id} className="flex items-center gap-3 px-4 py-2">
            <Badge>{PLATFORM[a.platform]}</Badge><span className="flex-1 min-w-0 truncate">{a.name}</span>
            <span className="tabular">{money(a.counted, a.currency)}</span>
            <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-bg hover:text-brand" title={tx('Aşağıda bul', 'Find below')} aria-label={tx(`${a.name}: aşağıda bul`, `${a.name}: find below`)}
              onClick={() => { setShow(''); setSearch(a.id) }}><Search size={14} /></button>
          </li>)}</ul>
        </Card>}

        <Card title={tx('Hesap eşleştirme', 'Account matching')} tint={TINT.ads} action={<div className="flex flex-wrap items-center gap-2 font-normal">
          <input type="search" className={`${field} w-56`} value={search} onChange={e => setSearch(e.target.value)}
            placeholder={tx('Hesap veya müşteri ara', 'Search account or customer')} aria-label={tx('Hesap veya müşteri ara', 'Search account or customer')} />
          <FilterSelect value={show} onChange={v => setShow(v as typeof show)} className={`${field} w-36`} aria-label={tx('Eşleşme', 'Matching')}>
            <option value="">{tx('Tüm hesaplar', 'All accounts')}</option>
            <option value="matched">{tx('Eşleşen', 'Matched')}</option>
            <option value="unmatched">{tx('Eşleşmeyen', 'Unmatched')}</option>
          </FilterSelect>
        </div>}>
          {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : visible.length === 0 ? <Empty>{tx('Bu filtrede satır yok.', 'Nothing matches this filter.')}</Empty> : (
            <div className="max-h-[32rem] min-h-80 overflow-auto"><table className="w-full min-w-[760px] text-sm">
              <THead tint={TINT.ads}>
                <th className={th}>{tx('Reklam hesabı', 'Ad account')}</th>
                <th className={th}>{tx('Müşteri ve hizmet', 'Customer and service')}</th>
                <th className={th}>{tx('Sayılan kampanyalar', 'Counted campaigns')}</th>
              </THead>
              <tbody>{visible.map(a => <tr key={keyOf(a)} className="border-t border-hairline">
                <td className="px-3 py-1.5"><span className="inline-flex items-center gap-2"><Badge>{PLATFORM[a.platform]}</Badge>{a.name}{a.currency !== 'TRY' && <Badge tone="amber">{a.currency}</Badge>}</span></td>
                <td className="px-3 py-1.5"><FilterSelect className={`${field} w-80 !py-1.5`} disabled={!!busy} value={a.subscription_id ?? ''}
                  aria-label={tx(`${a.name} müşterisi`, `Customer of ${a.name}`)}
                  onChange={v => change(a, { subscription_id: v ? Number(v) : null })}>
                  <option value="">—</option>
                  {services.filter(s => s.status === 'active' || s.id === a.subscription_id)
                    .map(s => <option key={s.id} value={s.id}>{s.companies.name} · {s.services.name}</option>)}
                </FilterSelect></td>
                <td className="px-3 py-1.5"><select className={`${field} !py-1.5`} disabled={!!busy} value={a.rule}
                  aria-label={tx(`${a.name} kampanya kuralı`, `Campaign rule of ${a.name}`)}
                  onChange={e => change(a, { rule: e.target.value as Account['rule'] })}>
                  <option value="trp">{tx('Yalnızca TRP', 'TRP only')}</option>
                  <option value="all">{tx('Tüm kampanyalar', 'All campaigns')}</option>
                </select>{a.rule === 'trp' && a.extra_campaigns.length > 0 && <span className="ml-2 text-xs text-muted">+{a.extra_campaigns.length}</span>}</td>
              </tr>)}</tbody>
            </table></div>
          )}
        </Card>
      </div>
    </>
  )
}

/** One ad account's part of the amount; campaigns that were left out open below it. */
function AccountLine({ a, extras, disabled, onToggle }: { a: ResultAccount; extras: string[]; disabled: boolean; onToggle: (id: string) => void }) {
  const { tx } = useLang()
  const out = a.excluded.reduce((sum, c) => sum + c.spend, 0)
  return <div className="mb-1 text-xs">
    <span className="text-muted">{PLATFORM[a.platform]}</span> {a.name} <span className="tabular">{money(a.counted, a.currency)}</span>
    {a.error && <span className="text-red-600"> · {a.error}</span>}
    {a.hidden > 0 && <span className="text-amber-700"> · {tx(`${a.hidden} kampanya panelde “yönetilmiyor” işaretli`, `${a.hidden} marked “not managed” in the panel`)}</span>}
    {a.excluded.length > 0 && <details>
      <summary className="cursor-pointer text-amber-700">{tx(`TRP dışı ${a.excluded.length} kampanya sayılmadı`, `${a.excluded.length} non-TRP not counted`)}: {money(out, a.currency)}</summary>
      <ul className="mt-1 space-y-0.5 pl-3">{a.excluded.map(c => <li key={c.id}>
        <label className="inline-flex items-center gap-1.5"><input type="checkbox" disabled={disabled} checked={extras.includes(c.id)} onChange={() => onToggle(c.id)} />
          {c.name} <span className="tabular">{money(c.spend, a.currency)}</span></label>
      </li>)}</ul>
      <p className="pl-3 text-muted">{tx('İşaretlenen kampanya bir sonraki almada sayılır.', 'A ticked campaign counts from the next import.')}</p>
    </details>}
  </div>
}
