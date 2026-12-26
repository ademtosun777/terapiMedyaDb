'use client'

import { useEffect, useState } from 'react'
import { Banknote, Coins } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { money } from '@/lib/format'

type Tx = (tr: string, en: string) => string
const RECEIVED = ['GBP', 'EUR', 'USD', 'AED', 'TRY']
const rate4 = (v: number, useGrouping = true) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 4, useGrouping }).format(v)
export const rateInput = (v: number) => rate4(v, false)
export const receivedOptions = (debtCurrency: string) => RECEIVED.filter(c => c !== debtCurrency)

/** The day's rate from the received currency to the debt currency; null while loading or when there is none. */
export function useDayRate(enabled: boolean, received: string, debt: string, date: string) {
  const key = `${received}|${debt}|${date}`
  const [found, setFound] = useState<{ key: string; rate: number | null }>({ key: '', rate: null })
  useEffect(() => {
    if (!enabled || !date) return
    let live = true
    createClient().from('exchange_rates').select('currency, rate_try, rate_date')
      .in('currency', [received, debt].filter(c => c !== 'TRY')).lte('rate_date', date)
      .order('rate_date', { ascending: false }).limit(20).then(({ data }) => {
        if (!live) return
        const tryOf = (c: string) => c === 'TRY' ? 1 : Number(data?.find(r => r.currency === c)?.rate_try ?? 0)
        const from = tryOf(received), to = tryOf(debt)
        setFound({ key, rate: from && to ? from / to : null })
      })
    return () => { live = false }
  }, [enabled, received, debt, date, key])
  return found.key === key ? found.rate : null
}

/** The two big buttons on top of a payment form. */
export function PaymentModes({ tx, foreign, onChange, className = '' }: { tx: Tx; foreign: boolean; onChange: (foreign: boolean) => void; className?: string }) {
  const modes = [
    { on: false, icon: Banknote, label: tx('Normal tahsilat', 'Regular payment') },
    { on: true, icon: Coins, label: tx('Başka döviz ile tahsilat', 'Payment in another currency') },
  ]
  return <div role="group" aria-label={tx('Tahsilat şekli', 'Payment type')} className={`grid grid-cols-2 gap-2 ${className}`}>
    {modes.map(({ on, icon: Icon, label }) => <button key={label} type="button" aria-pressed={foreign === on}
      onClick={() => { if (foreign !== on) onChange(on) }}
      className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${foreign === on ? 'border-brand bg-brand/15 text-ink' : 'border-line text-muted hover:bg-bg hover:text-ink'}`}>
      <Icon size={16} className={foreign === on ? 'text-brand' : ''} />{label}
    </button>)}
  </div>
}

/** What the received money is worth, the rate applied and how far it is from the debt. */
export function EquivalentBox({ tx, debtCurrency, receivedCurrency, received, credit, target, closeFull, dayRate, overText, className = '' }: {
  tx: Tx; debtCurrency: string; receivedCurrency: string; received: number | null; credit: number | null
  target: number; closeFull: boolean; dayRate: number | null; overText: string; className?: string
}) {
  // Positive is too much, negative too little.
  const difference = credit !== null && target > 0 ? Math.round((credit - target) * 100) / 100 : null
  const applied = closeFull && target > 0 ? target : credit
  return <div className={`rounded-xl border border-line bg-bg px-4 py-3 ${className}`}>
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-xs font-semibold">{tx(`${debtCurrency} Karşılığı`, `${debtCurrency} equivalent`)}</span>
      {dayRate !== null && <span className="text-[11px] text-muted tabular">{tx('Günün kuru', 'Day rate')}: 1 {receivedCurrency} = {rate4(dayRate)}</span>}
    </div>
    <p className="mt-1 text-3xl font-bold tabular leading-tight">{money(credit ?? 0, debtCurrency)}</p>
    {received && credit !== null && applied ? <p className="mt-1 text-xs text-muted tabular">
      {tx('Kesilen kur', 'Applied rate')}: 1 {receivedCurrency} = {rate4(applied / received)} {debtCurrency}</p> : null}
    {difference !== null && <p className={`mt-1 text-sm font-semibold tabular ${difference > 0.05 ? 'text-green-600' : difference < -0.05 ? 'text-red-400' : 'text-muted'}`}>
      {tx(`${debtCurrency} fark`, `${debtCurrency} difference`)}: {Math.abs(difference) <= 0.05
        ? tx('yok, borç kapanır', 'none, the debt is closed')
        : `${difference > 0 ? '+' : '−'}${money(Math.abs(difference), debtCurrency)} ${difference > 0 ? tx('fazla', 'over') : tx('eksik', 'short')}`}
      {Math.abs(difference) > 0.05 && <span className="font-normal text-muted"> · {closeFull ? tx('yok sayılır, borç kapanır', 'ignored, the debt is closed')
        : difference > 0 ? overText : tx('borç kalır', 'stays open')}</span>}
    </p>}
  </div>
}
