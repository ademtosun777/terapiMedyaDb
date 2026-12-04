'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { DateInput } from '@/components/DateInput'
import { Button, Modal, Notice, field } from '@/components/ui'
import { money, num, parseAmount } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { cashPayrollCurrencies, payrollCurrencies, roundMoney, type Component, type Payroll } from '@/lib/payroll'
import { createClient } from '@/lib/supabase/client'

type Account = { id: number; name: string; kind: string; entities: { name: string } }
type Rate = { currency: string; rate_try: number; rate_date: string }
type Count = { currency: string; counted_on: string; cash_count_lines: { denomination: number; pieces: number }[] }
type Balance = { id: number; currency: string; balance: number }
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

export function PayrollPaymentDialog({ row, component, label, remaining, previousAccount, canSeeCash, onClose, onSaved }: {
  row: Payroll; component: Component; label: string; remaining: number; previousAccount?: number
  canSeeCash: boolean; onClose: () => void; onSaved: () => void
}) {
  const { lang, tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const cash = component === 'cash'
  const [accounts, setAccounts] = useState<Account[]>([])
  const [account, setAccount] = useState('')
  const [date, setDate] = useState(today)
  const [parts, setParts] = useState<Record<string, string>>(() => cash ? {} : { [row.currency]: num(remaining) })
  const [transferCurrency, setTransferCurrency] = useState(row.currency)
  const [rates, setRates] = useState<{ date: string; rows: Rate[] } | null>(null)
  const [counts, setCounts] = useState<Count[]>([])
  const [balances, setBalances] = useState<Balance[]>([])
  const [suggestion, setSuggestion] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [acceptDifference, setAcceptDifference] = useState(false)
  const requestId = useRef<string | null>(null)
  const codes = cash ? cashPayrollCurrencies : [transferCurrency]

  useEffect(() => {
    let live = true
    supabase.from('accounts').select('id,name,kind,entities!inner(name)').eq('active', true).order('name').then(result => {
      if (!live) return
      if (result.error) setError(result.error.message)
      else setAccounts(result.data as unknown as Account[])
    })
    if (cash && canSeeCash) {
      Promise.all([
        supabase.from('cash_counts').select('currency,counted_on,cash_count_lines(denomination,pieces)')
          .eq('account_id', 1).order('counted_on', { ascending: false }).order('id', { ascending: false }),
        supabase.rpc('account_balances'),
      ]).then(([counts, balances]) => {
        if (!live) return
        if (counts.data) setCounts(counts.data as Count[])
        if (balances.data) setBalances(balances.data as Balance[])
      })
    }
    return () => { live = false }
  }, [canSeeCash, cash, supabase])

  useEffect(() => {
    if (!date) return
    let live = true
    Promise.all(payrollCurrencies.filter(code => code !== 'TRY').map(code =>
      supabase.from('exchange_rates').select('currency,rate_try,rate_date').eq('currency', code)
        .lte('rate_date', date).order('rate_date', { ascending: false }).limit(1).maybeSingle()
    )).then(results => {
      if (live) setRates({ date, rows: results.flatMap(result => result.data ? [result.data] : []) })
    })
    return () => { live = false }
  }, [date, supabase])

  const options = accounts.filter(a => cash ? a.id === 1 && a.kind === 'cash'
    : component === 'transfer' ? a.kind !== 'cash'
    : a.kind === 'bank' && a.entities.name === 'Terapi Medya')
  const selected = account || (options.find(a => a.id === previousAccount)?.id ?? (options.length === 1 ? options[0].id : ''))
  const rate = (code: string) => code === 'TRY' ? 1 : Number(rates?.date === date ? rates.rows.find(item => item.currency === code)?.rate_try : undefined)
  const baseRate = rate(row.currency)
  const lines = codes.flatMap(currency => parts[currency]?.trim() ? [{ currency, amount: parseAmount(parts[currency]) }] : [])
  const total = roundMoney(lines.reduce((sum, line) => sum + roundMoney(Number(line.amount) * rate(line.currency) / baseRate), 0))
  const difference = roundMoney(remaining - total)
  const canRound = cash && row.currency === 'TRY' && total > 0 && Math.abs(difference) > 0 && Math.abs(difference) <= 100
  const valid = !!date && date <= today() && !!selected && lines.length > 0 && lines.every(line => line.amount != null
    && Number.isFinite(line.amount) && line.amount > 0 && roundMoney(line.amount) === line.amount)
    && Number.isFinite(total) && total > 0 && (total <= remaining || (canRound && acceptDifference))
  const cashInventory = cashPayrollCurrencies.map(currency => ({
    currency, count: counts.find(row => row.currency === currency),
    balance: Number(balances.find(row => row.id === 1 && row.currency === currency)?.balance ?? 0),
  }))

  function proposeCash() {
    const tryAmount = parseAmount(parts.TRY ?? '') ?? 0
    if (!Number.isFinite(tryAmount) || tryAmount < 0 || !(baseRate > 0)) return
    let left = roundMoney(remaining - tryAmount / baseRate)
    const proposed: Record<string, string> = { TRY: parts.TRY ?? '' }
    const text: string[] = []
    for (const { currency, count, balance } of cashInventory) {
      const exchange = rate(currency) / baseRate
      if (currency === 'TRY' || !count || !Number.isFinite(exchange) || exchange <= 0 || balance <= 0 || left <= 0) continue
      let amount = 0
      const bills: string[] = []
      for (const note of [...count.cash_count_lines].sort((a, b) => Number(b.denomination) - Number(a.denomination))) {
        const face = Number(note.denomination)
        const budget = Math.min(balance, left / exchange) - amount
        const pieces = Math.min(Number(note.pieces), Math.floor(Math.max(0, budget) / face))
        if (pieces > 0) { bills.push(`${pieces} × ${face}`); amount += pieces * face }
      }
      if (amount > 0) {
        proposed[currency] = num(amount)
        left = roundMoney(left - roundMoney(amount * exchange))
        text.push(`${currency}: ${bills.join(' + ')}`)
      }
    }
    setParts(proposed)
    setSuggestion(text)
    setAcceptDifference(false)
  }

  return <Modal wide title={`${row.employee_name} · ${label}`} onClose={() => { if (!busy) onClose() }}>
    <form className="space-y-3" onSubmit={async event => {
      event.preventDefault()
      if (!valid || busy) return
      setBusy(true); setError('')
      requestId.current ??= crypto.randomUUID()
      const result = await supabase.rpc('record_payroll_payment', {
        p_payroll: row.id, p_component: component, p_account: Number(selected), p_date: date, p_lines: lines,
        p_request: requestId.current,
        p_allow_cash_rounding: canRound && acceptDifference,
      })
      setBusy(false)
      if (result.error) { setError(result.error.message); return }
      onSaved()
    }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">{tx('Ödeme hesabı', 'Payment account')}
          <select className={field} value={selected} disabled={busy || cash} onChange={event => setAccount(event.target.value)}>
            <option value="">{tx('Hesap seçin', 'Choose account')}</option>
            {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">{tx('Ödeme tarihi', 'Payment date')}
          <DateInput className={field} value={date} max={today()} disabled={busy} onChange={event => { setDate(event.target.value); setSuggestion([]) }} />
        </label>
        {!cash && <label className="grid gap-1 text-sm">{tx('Ödeme para birimi', 'Payment currency')}
          <select className={field} value={transferCurrency} disabled={busy} onChange={event => setTransferCurrency(event.target.value)}>
            {payrollCurrencies.map(currency => <option key={currency}>{currency}</option>)}
          </select>
        </label>}
      </div>
      <div className="flex flex-wrap gap-2">
        {codes.map(currency => <label key={currency} className="grid gap-1 text-xs">
          {currency}
          <input className={`${field} w-24 tabular`} inputMode="decimal" value={parts[currency] ?? ''} disabled={busy}
            onChange={event => { setParts(current => ({ ...current, [currency]: event.target.value })); setSuggestion([]); setAcceptDifference(false) }} />
        </label>)}
      </div>
      <p className="text-sm tabular">{tx('Kalan', 'Outstanding')} {money(remaining, row.currency)} · {tx('Bu ödeme', 'This payment')} {Number.isFinite(total) ? money(total, row.currency) : '—'}</p>
      {rates?.date === date && <p className="text-xs text-gray-600">{rates.rows.filter(item => new Set([row.currency, ...lines.map(line => line.currency)]).has(item.currency))
        .map(item => `1 ${item.currency} = ${money(item.rate_try, 'TRY')} (${fmtDate(item.rate_date, lang)})`).join(' · ')}</p>}
      {cash && canSeeCash && <div className="space-y-2 rounded-xl bg-bg p-3 text-xs">
        <Button type="button" variant="ghost" disabled={busy || !counts.length || date !== today()} onClick={proposeCash}>
          {tx('Kalan için döviz öner', 'Suggest foreign cash for the remainder')}
        </Button>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-gray-600">
          {cashInventory.filter(row => row.count).map(({ currency, count, balance }) =>
            <span key={currency}>{money(balance, currency)} · {tx('sayım', 'count')} {fmtDate(count?.counted_on, lang)}</span>)}
        </div>
        {suggestion.map(line => <p key={line}>{line}</p>)}
        <p className="text-gray-600">{tx('Öneri son sayımı ve kayıtlı kasa bakiyesini kullanır. Ödemeden önce banknotları kontrol edin.', 'The suggestion uses the last count and recorded cash balance. Check the actual notes before payment.')}</p>
      </div>}
      {canRound && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="accent-brand" checked={acceptDifference} onChange={event => setAcceptDifference(event.target.checked)} />
        {tx(`${money(Math.abs(difference), 'TRY')} kur farkıyla ödemeyi kapat`, `Settle with a ${money(Math.abs(difference), 'TRY')} exchange difference`)}
      </label>}
      {Number.isFinite(total) && total > remaining && !canRound && <Notice tone="red">{tx('Girilen toplam kalan borcu aşıyor.', 'The entered amount exceeds the outstanding balance.')}</Notice>}
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button type="submit" disabled={!valid || busy}>{busy ? tx('Kaydediliyor…', 'Saving…') : tx('Yapılan Ödemeyi Kaydet', 'Record Completed Payment')}</Button>
      </div>
    </form>
  </Modal>
}
