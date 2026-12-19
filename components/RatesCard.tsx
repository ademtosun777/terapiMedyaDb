'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, TrendingUp } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { Card } from '@/components/ui'

type Row = { rate_date: string; currency: string; rate_try: number }
const SHOWN = ['USD', 'EUR', 'GBP', 'AED']
const isWeekday = () => { const d = new Date().getDay(); return d !== 0 && d !== 6 }

/** Latest TCMB rates. For admin/muhasebe it pulls today's file once when it is missing. */
export function RatesCard({ compact = false, inline = false, currencyControl }: { compact?: boolean; inline?: boolean; currencyControl?: React.ReactNode } = {}) {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const { lang, tx } = useLang()
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const tried = useRef(false)

  useEffect(() => {
    let live = true
    supabase.from('exchange_rates').select('rate_date, currency, rate_try').in('currency', SHOWN)
      .order('rate_date', { ascending: false }).limit(SHOWN.length * 2)
      .then(({ data }) => { if (live) setRows(data ?? []) })
    return () => { live = false }
  }, [supabase, reload])

  async function refresh() {
    setBusy(true)
    setError('')
    const res = await fetch('/api/rates', { method: 'POST' })
    const body = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) setError(body.error ?? res.statusText)
    else setReload(r => r + 1)
  }

  const latest = rows[0]?.rate_date
  const today = new Date().toLocaleDateString('sv-SE')
  // Once per visit: if today's rates are missing on a business day, fetch them.
  useEffect(() => {
    if (tried.current || !canFinance(me?.role) || rows.length === 0 || latest === today || !isWeekday()) return
    tried.current = true
    fetch('/api/rates', { method: 'POST' }).then(r => { if (r.ok) setReload(x => x + 1) })
  }, [me, rows.length, latest, today])

  const current = SHOWN.map(c => ({ c, now: rows.find(r => r.currency === c), prev: rows.filter(r => r.currency === c)[1] }))

  const number = (v: number) => v.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (inline) return (
    <div className="flex h-9 items-center gap-3 rounded-xl border border-line px-3 text-xs" title={latest ? tx(`TCMB döviz alış · ${fmtDate(latest, lang)}`, `TCMB forex buying · ${fmtDate(latest, lang)}`) : undefined}>
      <TrendingUp size={14} className="text-brand" aria-hidden="true" />
      {current.map(({ c, now }) => <span key={c} className="whitespace-nowrap"><span className="text-muted">{c}</span> <span className="font-semibold tabular">{now ? number(Number(now.rate_try)) : '—'}</span></span>)}
      {canFinance(me?.role) && <button onClick={refresh} disabled={busy} aria-label={tx('Kurları güncelle', 'Refresh rates')} title={tx('Kurları güncelle', 'Refresh rates')} className="text-muted hover:text-brand disabled:opacity-50">
        <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /></button>}
    </div>
  )

  return (
    <Card title={compact ? tx('TCMB kurları', 'TCMB rates') : tx('TCMB kurları (döviz alış)', 'TCMB rates (forex buying)')}
      icon={<TrendingUp size={16} color="var(--brand)" />} tint="color-mix(in srgb, #e9fdfd var(--tm), transparent)" className={compact ? 'h-full min-w-0' : undefined}
      action={<div className="flex flex-wrap items-center gap-2">
        {currencyControl}
        {canFinance(me?.role) && (
        <button onClick={refresh} disabled={busy} className="flex items-center gap-1 text-xs text-brand hover:underline disabled:opacity-50">
          <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {tx('Güncelle', 'Refresh')}
        </button>
        )}
      </div>}>
      <div className={compact ? 'grid grid-cols-2 gap-x-3 gap-y-2 px-3 py-2' : 'grid grid-cols-2 sm:grid-cols-4 divide-x divide-line'}>
        {current.map(({ c, now, prev }) => {
          const diff = now && prev ? Number(now.rate_try) - Number(prev.rate_try) : 0
          return (
            <div key={c} className={compact ? 'flex flex-wrap items-baseline justify-between gap-x-2 rounded-lg bg-bg px-2 py-1.5' : 'px-4 py-3'}>
              <p className="text-xs font-semibold text-muted">{c}</p>
              <p className={compact ? 'text-sm tabular' : 'text-lg font-bold tabular'}>{now ? Number(now.rate_try).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { minimumFractionDigits: 4 }) : '—'}</p>
              {!compact && diff !== 0 && <p className="text-[11px] tabular" style={{ color: diff > 0 ? 'var(--c-green)' : 'var(--c-red)' }}>{diff > 0 ? '▲' : '▼'} {Math.abs(diff).toLocaleString('tr-TR', { minimumFractionDigits: 4 })}</p>}
            </div>
          )
        })}
      </div>
      <p className="px-4 py-2 border-t border-line text-[11px] text-muted">
        {latest ? compact ? tx(`Döviz alış · ${fmtDate(latest, lang)}`, `Forex buying · ${fmtDate(latest, lang)}`) : tx(`Son kur tarihi: ${fmtDate(latest, lang)}. Dövizli kayıtlar kendi tarihindeki kurla TL’ye çevrilir.`,
          `Latest rate date: ${fmtDate(latest, lang)}. Foreign-currency records use the rate of their own date.`)
          : tx('Henüz kur yok.', 'No rates yet.')}
        {error && <span className="text-red-500 ml-2">{error}</span>}
      </p>
    </Card>
  )
}
