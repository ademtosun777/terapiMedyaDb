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
export function RatesCard() {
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

  return (
    <Card title={tx('TCMB kurları (döviz alış)', 'TCMB rates (forex buying)')} icon={<TrendingUp size={16} color="#E8673A" />} tint="#e9fdfd"
      action={canFinance(me?.role) && (
        <button onClick={refresh} disabled={busy} className="flex items-center gap-1 text-xs text-brand hover:underline disabled:opacity-50">
          <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> {tx('Güncelle', 'Refresh')}
        </button>
      )}>
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-line">
        {current.map(({ c, now, prev }) => {
          const diff = now && prev ? Number(now.rate_try) - Number(prev.rate_try) : 0
          return (
            <div key={c} className="px-4 py-3">
              <p className="text-xs font-semibold text-muted">{c}</p>
              <p className="text-lg font-bold tabular">{now ? Number(now.rate_try).toLocaleString('tr-TR', { minimumFractionDigits: 4 }) : '—'}</p>
              {diff !== 0 && <p className="text-[11px] tabular" style={{ color: diff > 0 ? '#16A34A' : '#EF4444' }}>{diff > 0 ? '▲' : '▼'} {Math.abs(diff).toLocaleString('tr-TR', { minimumFractionDigits: 4 })}</p>}
            </div>
          )
        })}
      </div>
      <p className="px-4 py-2 border-t border-line text-[11px] text-muted">
        {latest ? tx(`Son kur tarihi: ${fmtDate(latest, lang)}. Dövizli kayıtlar kendi tarihindeki kurla TL’ye çevrilir.`,
          `Latest rate date: ${fmtDate(latest, lang)}. Foreign-currency records use the rate of their own date.`)
          : tx('Henüz kur yok.', 'No rates yet.')}
        {error && <span className="text-red-500 ml-2">{error}</span>}
      </p>
    </Card>
  )
}
