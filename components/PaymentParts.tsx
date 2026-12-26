'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Banknote, Coins } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { money } from '@/lib/format'
import { field } from '@/components/ui'

type Tx = (tr: string, en: string) => string
const RECEIVED = ['GBP', 'EUR', 'USD', 'AED', 'TRY']
const rate4 = (v: number) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(v)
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
        setFound({ key, rate: from && to ? Math.round(from / to * 10000) / 10000 : null })
      })
    return () => { live = false }
  }, [enabled, received, debt, date, key])
  return found.key === key ? found.rate : null
}

/** The two big buttons on top of a payment form. */
export function PaymentModes({ tx, foreign, onChange, className = '' }: { tx: Tx; foreign: boolean; onChange: (foreign: boolean) => void; className?: string }) {
  const modes = [
    { on: false, icon: Banknote, label: tx('Normal tahsilat', 'Regular payment') },
    { on: true, icon: Coins, label: tx('Farklı döviz ile tahsilat', 'Payment in a different currency') },
  ]
  return <div role="group" aria-label={tx('Tahsilat şekli', 'Payment type')} className={`grid grid-cols-2 gap-2 ${className}`}>
    {modes.map(({ on, icon: Icon, label }) => <button key={label} type="button" aria-pressed={foreign === on}
      onClick={() => { if (foreign !== on) onChange(on) }}
      className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-colors ${foreign === on ? 'border-brand bg-brand/15 text-ink' : 'border-line text-muted hover:bg-bg hover:text-ink'}`}>
      <Icon size={16} className={foreign === on ? 'text-brand' : ''} />{label}
    </button>)}
  </div>
}

const RECEIVED_BLOCK = 'grid content-start gap-3 rounded-xl border border-brand/40 bg-brand/10 px-4 pb-4 pt-3 sm:grid-cols-3'
/** Account, date and note: the glass box above the money. */
export const DETAILS_BOX = 'glass-table mb-3 grid gap-3 rounded-xl border border-line bg-gray-50 px-4 pb-4 pt-3 sm:grid-cols-3'
const SUMMARY_BOX = 'grid gap-3 rounded-xl border border-line bg-bg px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto]'

/** The two results of a payment, on the right of the summary box. received null: not shown. */
function Outcome({ tx, received, receivedCurrency, applied, debtCurrency, debtPicker }: {
  tx: Tx; received: number | null; receivedCurrency: string; applied: number; debtCurrency: string; debtPicker?: ReactNode
}) {
  return <dl className="grid min-w-44 content-center gap-2 border-t border-line pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0 sm:text-right">
    {received !== null && <div>
      <dt className="text-xs font-semibold">{tx('Kasaya girecek', 'Goes into the account')}</dt>
      <dd className="text-xl font-bold leading-tight text-green-600 tabular">{money(received, receivedCurrency)}</dd>
    </div>}
    <div>
      <dt className="inline-flex items-center gap-2 text-xs font-semibold">{tx('Borçtan düşülecek', 'Taken off the debt')}{debtPicker}</dt>
      <dd className="text-xl font-bold leading-tight text-brand tabular">{money(applied, debtCurrency)}</dd>
    </div>
  </dl>
}

/** The regular payment: same tinted block, one currency. onAmount left out: the amount is fixed. */
export function RegularMoney({ tx, title, currency, currencies, onCurrency, amount, onAmount, children }: {
  tx: Tx; title?: string; currency: string; currencies?: string[]; onCurrency?: (v: string) => void
  amount: string; onAmount?: (v: string) => void; children?: ReactNode
}) {
  const input = `${field} mt-1 w-full min-w-0`
  return <fieldset className={RECEIVED_BLOCK}>
    <p className="text-sm font-bold sm:col-span-3">{title ?? tx('Müşteriden gelen para', 'Money received from the customer')}</p>
    {onCurrency && currencies ? <label className="text-xs font-semibold">{tx('Para birimi', 'Currency')}
      <select value={currency} onChange={e => onCurrency(e.target.value)} className={input}>{currencies.map(c => <option key={c}>{c}</option>)}</select>
    </label> : <div className="text-xs font-semibold">{tx('Para birimi', 'Currency')}<p className="mt-1 py-2 text-sm">{currency}</p></div>}
    {onAmount ? <label className="text-xs font-semibold sm:col-span-2">{tx('Tutar', 'Amount')}
      <input inputMode="decimal" value={amount} onChange={e => onAmount(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
    </label> : <div className="text-right text-xs font-semibold sm:col-span-2">{tx('Tutar', 'Amount')}<p className="mt-1 py-2 text-sm tabular">{amount}</p></div>}
    {children && <div className="sm:col-span-3">{children}</div>}
  </fieldset>
}

/** What is still owed after a regular payment: by the customer, on the selected orders or on one part of a plan. */
export function RemainingBox({ tx, of = 'customer', currency, amount, target, applied, showReceived = true, overText, overIsError = false }: {
  tx: Tx; of?: 'customer' | 'orders' | 'part'; currency: string; amount: number; target: number; applied: number; showReceived?: boolean; overText: string; overIsError?: boolean
}) {
  const [leftLabel, nowLabel, closedLabel] = {
    customer: [tx('Ödemeden sonra kalan borç', 'Debt left after this payment'), tx('Şu anki borç', 'Debt now'), tx('Borç kapanır', 'The debt is closed')],
    orders: [tx('Seçili siparişlerden kalan', 'Left on the selected orders'), tx('Seçili siparişler', 'Selected orders'), tx('Seçili siparişler kapanır', 'The selected orders are closed')],
    part: [tx('Bu kalemden kalan', 'Left on this part'), tx('Kalemin şu anki tutarı', 'This part now'), tx('Kalem kapanır', 'This part is closed')],
  }[of]
  const over = Math.round((amount - applied) * 100) / 100
  const left = Math.max(0, Math.round((target - applied) * 100) / 100)
  return <div className={SUMMARY_BOX}>
    <div>
      <p className="text-xs font-semibold">{leftLabel}</p>
      <p className="mt-1 text-3xl font-bold tabular leading-tight">{money(left, currency)}</p>
      <p className="mt-1 text-xs text-muted tabular">{nowLabel}: {money(target, currency)}</p>
      {over > 0.05 ? <p className={`mt-1 text-sm font-semibold tabular ${overIsError ? 'text-red-400' : 'text-green-600'}`}>+{money(over, currency)} <span className="font-normal text-muted">· {overText}</span></p>
        : amount > 0 && left <= 0.05 && target > 0 && <p className="mt-1 text-sm font-semibold text-green-600">{closedLabel}</p>}
    </div>
    <Outcome tx={tx} received={showReceived ? amount : null} receivedCurrency={currency} applied={applied} debtCurrency={currency} />
  </div>
}

/** The money that came in, in its own tinted block so it is not mixed up with the debt. */
export function ReceivedMoney({ tx, debtCurrency, currency, onCurrency, amount, onAmount, rate, children }: {
  tx: Tx; debtCurrency: string; currency: string; onCurrency: (v: string) => void
  amount: string; onAmount: (v: string) => void; rate: number | null; children?: ReactNode
}) {
  const input = `${field} mt-1 w-full min-w-0`
  return <fieldset className={RECEIVED_BLOCK}>
    <p className="text-sm font-bold sm:col-span-3">{tx('Müşteriden gelen para', 'Money received from the customer')}</p>
    <label className="text-xs font-semibold">{tx('Gelen para birimi', 'Received currency')}
      <select value={currency} onChange={e => onCurrency(e.target.value)} className={input}>
        {receivedOptions(debtCurrency).map(c => <option key={c}>{c}</option>)}
      </select>
    </label>
    <label className="text-xs font-semibold">{tx('Gelen tutar', 'Amount received')}
      <input inputMode="decimal" value={amount} onChange={e => onAmount(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
    </label>
    <div className="text-right text-xs font-semibold">{tx(`Kur (${debtCurrency})`, `Rate (${debtCurrency})`)}
      <p className="mt-1 py-2 text-sm tabular">{rate === null ? '—' : rate4(rate)}</p>
    </div>
    {children && <div className="sm:col-span-3">{children}</div>}
  </fieldset>
}

/** What the received money is worth, the rate applied and how far it is from the debt. */
export function EquivalentBox({ tx, debtCurrency, receivedCurrency, received, credit, target, closeFull, dayRate, overText, debtPicker, className = '' }: {
  tx: Tx; debtCurrency: string; receivedCurrency: string; received: number | null; credit: number | null
  target: number; closeFull: boolean; dayRate: number | null; overText: string; debtPicker?: ReactNode; className?: string
}) {
  // Positive is too much, negative too little.
  const difference = credit !== null && target > 0 ? Math.round((credit - target) * 100) / 100 : null
  const applied = closeFull && target > 0 ? target : credit
  return <div className={`${SUMMARY_BOX} ${className}`}>
    <div>
      <p className="text-xs font-semibold">{tx(`${debtCurrency} Karşılığı`, `${debtCurrency} equivalent`)}
        {dayRate !== null && <span className="font-normal text-muted tabular" title={tx('Seçilen tarihin kuru', 'Rate on the chosen date')}> (1 {receivedCurrency} = {rate4(dayRate)})</span>}</p>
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
    <Outcome tx={tx} received={received ?? 0} receivedCurrency={receivedCurrency} applied={applied ?? 0} debtCurrency={debtCurrency} debtPicker={debtPicker} />
  </div>
}
