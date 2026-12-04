'use client'

import { useEffect, useMemo, useState } from 'react'
import { Wallet } from 'lucide-react'
import { Card, field } from '@/components/ui'
import { createClient } from '@/lib/supabase/client'
import { fmtDate, locale, useLang } from '@/lib/i18n'

type Balance = { currency: string; balance: number; active: boolean }
type Rate = { currency: string; rate_date: string; rate_try: number }
const currencies = ['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF']

export function AccountSummaryCard({ title, icon, action, children, compact = true }: {
  title: string; icon: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; compact?: boolean
}) {
  return <Card className={compact ? 'flex h-full min-w-0 flex-col p-3' : 'mb-4 p-4 sm:px-5'}>
    <div className="mb-2 flex min-h-8 flex-wrap items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">{icon}</span>
        {title}
      </p>
      {action}
    </div>
    {children}
  </Card>
}

export function useAccountRates(enabled = true) {
  const supabase = useMemo(() => createClient(), [])
  const [rates, setRates] = useState<Rate[] | null>(null)
  const [rateError, setRateError] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let live = true
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
    Promise.all(currencies.filter(code => code !== 'TRY').map(code =>
      supabase.from('exchange_rates').select('currency,rate_date,rate_try')
        .eq('currency', code).lte('rate_date', today).order('rate_date', { ascending: false }).limit(1).maybeSingle()
    )).then(results => {
      if (!live) return
      setRateError(results.some(result => result.error))
      setRates(results.flatMap(result => result.data ? [result.data] : []))
    })
    return () => { live = false }
  }, [enabled, supabase])
  return { rates, rateError }
}

export function convertAccountBalance(lines: { currency: string; balance: number }[], currency: string, rates: Rate[] | null) {
  const lookup = new Map(rates?.map(rate => [rate.currency, Number(rate.rate_try)]))
  lookup.set('TRY', 1)
  let total = 0
  for (const line of lines) {
    if (!Number(line.balance)) continue
    if (line.currency === currency) {
      total += Number(line.balance)
      continue
    }
    const from = lookup.get(line.currency)
    const to = lookup.get(currency)
    if (!from || !to) return null
    total += Number(line.balance) * from / to
  }
  return total
}

export function AccountBalanceTotal({ balances, compact = false, showDetails = true, currency: selectedCurrency, onCurrency, exchange }: {
  balances?: Balance[] | null; compact?: boolean; currency?: string; onCurrency?: (code: string) => void
  showDetails?: boolean
  exchange?: ReturnType<typeof useAccountRates>
}) {
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx } = useLang()
  const [localCurrency, setCurrency] = useState('TRY')
  const currency = selectedCurrency ?? localCurrency
  const [loaded, setLoaded] = useState<Balance[] | null>(null)
  const localExchange = useAccountRates(!exchange)
  const { rates, rateError } = exchange ?? localExchange
  const [error, setError] = useState(false)
  const needsBalances = balances === undefined

  useEffect(() => {
    if (!needsBalances) return
    let live = true
    supabase.rpc('account_balances').then(result => {
      if (!live) return
      if (result.error) setError(true)
      else setLoaded(result.data as Balance[])
    })
    return () => { live = false }
  }, [needsBalances, supabase])

  const source = balances ?? loaded
  const totals = new Map<string, number>()
  for (const row of source ?? []) {
    if (row.active) totals.set(row.currency, (totals.get(row.currency) ?? 0) + Number(row.balance))
  }
  const used = [...totals].filter(([, amount]) => amount !== 0)
  const rateByCurrency = new Map(rates?.map(rate => [rate.currency, rate]))
  const rateFor = (code: string) => code === 'TRY' ? 1 : Number(rateByCurrency.get(code)?.rate_try)
  const rateKeys = new Set<string>()
  for (const [code] of used) {
    if (code !== currency) {
      if (code !== 'TRY') rateKeys.add(code)
      if (currency !== 'TRY') rateKeys.add(currency)
    }
  }
  const missing = [...rateKeys].filter(code => !(rateFor(code) > 0))
  const total = convertAccountBalance(used.map(([currency, balance]) => ({ currency, balance })), currency, rates)
  const failed = error || (rateError && missing.length > 0)
  const pending = source === null || (rates === null && rateKeys.size > 0)

  return <AccountSummaryCard compact={compact} title={tx('Toplam bakiye', 'Total balance')} icon={<Wallet size={16} aria-hidden="true" />}
    action={<select aria-label={tx('Para birimi', 'Currency')} value={currency} onChange={event => (onCurrency ?? setCurrency)(event.target.value)}
      className={`${field} ${compact ? 'px-2 py-1 text-xs' : ''}`}>
      {currencies.map(code => <option key={code}>{code}</option>)}
    </select>}>
    <p className={`mt-1 font-bold tabular ${compact ? 'text-xl' : 'text-3xl'}`}>{failed || pending || total === null ? '—' : total.toLocaleString(locale(lang), { maximumFractionDigits: 0 }) + ' ' + currency}</p>
    {!showDetails && !failed && !pending && total !== null && (
      <p className="mt-2 max-w-[32ch] border-t border-line pt-2 text-xs leading-relaxed text-gray-600">
        {tx('Aktif kasa, banka, online ve şahsi hesapların net toplamı.', 'Net total across active cash, bank, online and personal accounts.')}
      </p>
    )}
    {(showDetails || failed || pending || missing.length > 0) && <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs text-gray-600">
      <p>{failed ? tx('Bakiye veya kurlar yüklenemedi.', 'Could not load balances or rates.')
        : pending ? tx('Hesaplanıyor…', 'Calculating…')
        : missing.length ? tx('Kur bulunamadı: ', 'Rates unavailable: ') + missing.join(', ')
        : tx('Aktif hesapların yaklaşık toplamı', 'Approximate total for active accounts')}</p>
      {showDetails && rates && !failed && !pending && !missing.length && rateKeys.size > 0 && (
        <details className="group relative ml-auto">
          <summary className="cursor-pointer whitespace-nowrap font-semibold text-brand">{tx('Döviz kurları', 'Exchange rates')}</summary>
          <ul className="absolute right-0 z-10 mt-2 w-max max-w-[min(17rem,80vw)] space-y-1 rounded-xl border border-line bg-white p-3 shadow-sm">
            {[...rateKeys].map(code => <li key={code}>1 {code} = {rateFor(code).toLocaleString(lang, { maximumFractionDigits: 6 })} TRY · {fmtDate(rateByCurrency.get(code)?.rate_date, lang)}</li>)}
          </ul>
        </details>
      )}
    </div>}
  </AccountSummaryCard>
}
