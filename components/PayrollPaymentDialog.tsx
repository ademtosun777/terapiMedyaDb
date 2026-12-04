'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { DateInput } from '@/components/DateInput'
import { Button, Modal, Notice, field } from '@/components/ui'
import { money, num, parseAmount } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { cashPayrollCurrencies, payrollCurrencies, payrollPaymentColors, roundMoney, type Component, type Payroll } from '@/lib/payroll'
import { suggestPayrollCash } from '@/lib/payroll-cash'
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
  const [cashCounts, setCashCounts] = useState<{ accountId: number; date: string; rows: Count[] } | null>(null)
  const [balances, setBalances] = useState<Balance[]>([])
  const [suggestion, setSuggestion] = useState<ReturnType<typeof suggestPayrollCash> | undefined>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [acceptDifference, setAcceptDifference] = useState(false)
  const requestId = useRef<string | null>(null)
  const codes = cash ? cashPayrollCurrencies : [transferCurrency]
  const options = accounts.filter(a => cash ? a.kind === 'cash'
    : component === 'transfer' ? a.kind !== 'cash'
    : a.kind === 'bank' && a.entities.name === 'Terapi Medya')
  const selected = account || (options.find(a => a.id === previousAccount)?.id ?? (options.length === 1 ? options[0].id : ''))
  const accountId = Number(selected)
  const counts = cashCounts && cashCounts.accountId === accountId && cashCounts.date === date ? cashCounts.rows : []

  useEffect(() => {
    let live = true
    supabase.from('accounts').select('id,name,kind,entities!inner(name)').eq('active', true).order('name').then(result => {
      if (!live) return
      if (result.error) setError(result.error.message)
      else setAccounts(result.data as unknown as Account[])
    })
    if (cash && canSeeCash) {
      supabase.rpc('account_balances').then(balances => {
        if (!live) return
        if (balances.data) setBalances(balances.data as Balance[])
      })
    }
    return () => { live = false }
  }, [canSeeCash, cash, supabase])

  useEffect(() => {
    if (!cash || !canSeeCash || !accountId || !date) return
    const controller = new AbortController()
    supabase.from('cash_counts').select('currency,counted_on,cash_count_lines(denomination,pieces)')
      .eq('account_id', accountId).lte('counted_on', date)
      .order('counted_on', { ascending: false }).order('id', { ascending: false })
      .abortSignal(controller.signal).then(result => {
        if (!controller.signal.aborted && result.data) setCashCounts({ accountId, date, rows: result.data as Count[] })
      })
    return () => controller.abort()
  }, [accountId, canSeeCash, cash, date, supabase])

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
    balance: Number(balances.find(row => row.id === accountId && row.currency === currency)?.balance ?? 0),
  }))

  function proposeCash() {
    const tryAmount = parts.TRY?.trim() ? parseAmount(parts.TRY) : 0
    if (tryAmount === null || !Number.isFinite(tryAmount) || tryAmount < 0 || !(baseRate > 0)) {
      setError(tx('Geçerli bir TL tutarı girin ve kuru kontrol edin.', 'Enter a valid TRY amount and check the exchange rate.'))
      return
    }
    setError('')
    const left = roundMoney(remaining - roundMoney(tryAmount / baseRate))
    const tolerance = row.currency === 'TRY' ? 100 : 0
    const proposed = tryAmount > 0 && Math.abs(left) <= tolerance ? [] : suggestPayrollCash(left,
      cashInventory.flatMap(({ currency, count, balance }) => currency === 'TRY' || !count ? [] : [{
        currency, balance, rate: rate(currency) / baseRate,
        notes: count.cash_count_lines.map(note => ({ denomination: Number(note.denomination), pieces: Number(note.pieces) })),
      }]), tolerance)
    setParts({ TRY: parts.TRY ?? '', ...Object.fromEntries((proposed ?? []).map(item => [item.currency, num(item.amount)])) })
    setSuggestion(proposed)
    setAcceptDifference(false)
  }

  const showSuggestion = cash && canSeeCash
  return <Modal wide={cash} tint={payrollPaymentColors[component].tint} title={`${row.employee_name} · ${label}`} onClose={() => { if (!busy) onClose() }}>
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
      <div className="grid items-end gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm">{tx('Ödeme hesabı', 'Payment account')}
          <select className={`${field} min-w-0`} value={selected} disabled={busy} onChange={event => {
            setAccount(event.target.value)
            if (cash) {
              if (suggestion?.length) setParts(current => ({ TRY: current.TRY ?? '' }))
              setSuggestion(undefined)
              setAcceptDifference(false)
            }
          }}>
            <option value="">{tx('Hesap seçin', 'Choose account')}</option>
            {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">{tx('Ödeme tarihi', 'Payment date')}
          <DateInput className={field} value={date} max={today()} disabled={busy} onChange={event => {
            setDate(event.target.value)
            if (suggestion?.length) setParts(current => ({ TRY: current.TRY ?? '' }))
            setSuggestion(undefined)
            setAcceptDifference(false)
          }} />
        </label>
        {!cash && <>
          <label className="grid gap-1 text-sm">{tx('Ödeme tutarı', 'Payment amount')}
            <input className={`${field} min-w-0 text-right tabular`} inputMode="decimal"
              value={parts[transferCurrency] ?? ''} disabled={busy}
              onChange={event => setParts(current => ({ ...current, [transferCurrency]: event.target.value }))} />
          </label>
          <label className="grid gap-1 text-sm">{tx('Para birimi', 'Currency')}
            <select className={field} value={transferCurrency} disabled={busy} onChange={event => setTransferCurrency(event.target.value)}>
              {payrollCurrencies.map(currency => <option key={currency}>{currency}</option>)}
            </select>
          </label>
        </>}
      </div>
      {cash && <div className={`grid items-start gap-3 ${showSuggestion ? 'sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' : ''}`}>
      <section className="space-y-2 rounded-xl border border-line p-3">
      <h3 className={`inline-flex rounded-md px-2 py-1 text-xs ${payrollPaymentColors[component].badge}`}>{tx('Ödeme tutarı', 'Payment amount')}</h3>
      <div className="grid grid-cols-2 gap-2">
        {codes.map(currency => <label key={currency} className="grid gap-1 text-xs">
          {currency}
          <input className={`${field} min-w-0 w-full text-right tabular ${currency === 'TRY' ? 'border-[#e9bba0] bg-[#fff1e7]' : ''}`} inputMode="decimal" value={parts[currency] ?? ''} disabled={busy}
            onChange={event => { setParts(current => ({ ...current, [currency]: event.target.value })); setSuggestion(undefined); setAcceptDifference(false) }} />
        </label>)}
      </div>
      </section>
      {showSuggestion && <section className="space-y-2 rounded-xl border border-[#f0d9ca] bg-[#fff8f3] p-3 text-xs">
        <Button type="button" variant="ghost" className="!bg-[#fff1e7] !text-[#854823]" disabled={busy || !counts.length || date !== today() || !(baseRate > 0)} onClick={proposeCash}>
          {tx('Döviz öner', 'Suggest foreign cash')}
        </Button>
        <div className="space-y-1 text-gray-600">
          {cashInventory.filter(row => row.count).map(({ currency, count, balance }) =>
            <p key={currency} className="flex justify-between gap-2 tabular"><span>{tx('Sayım', 'Count')} {fmtDate(count?.counted_on, lang)}</span><span>{money(balance, currency)}</span></p>)}
        </div>
        <p className="text-gray-600">{tx('Vereceğiniz TL’yi girin. Sistem seçili kasanın son sayımındaki banknotlarla kalan tutarı tamamlamaya çalışır.', 'Enter the TRY you will pay. The system uses banknotes from the selected cash account’s latest count to cover the remainder.')}</p>
        {suggestion === null && <p className="text-red-700">{row.currency === 'TRY'
          ? tx('Bu kasada farkı 100 TL veya altına indirecek kombinasyon bulunamadı. TL tutarını değiştirin veya başka bir kasa seçin.', 'No combination in this cash account brings the difference within TRY 100. Adjust the TRY amount or choose another account.')
          : tx('Bu kasada kalan tutarı tam karşılayan banknot kombinasyonu bulunamadı.', 'No banknote combination in this cash account matches the remainder exactly.')}</p>}
        {suggestion && <div className="space-y-1 rounded-lg border border-line bg-white px-3 py-2 tabular">
          {suggestion.map(item => <div key={item.currency} className="grid grid-cols-[1fr_auto] gap-x-2">
            <span>{money(item.amount, item.currency)}</span><span className="text-right">{money(item.equivalent, row.currency)}</span>
            <span className="col-span-2 text-gray-600">{item.notes.map(([note, count]) => `${count} × ${note}`).join(' + ')}</span>
          </div>)}
          {!suggestion.length && <p>{tx('Girdiğiniz TL tutarı yeterli.', 'The TRY amount you entered is sufficient.')}</p>}
          <p className={difference === 0 ? 'text-emerald-800' : 'text-[#854823]'}>{difference === 0
            ? tx('Tutar tam karşılanıyor', 'Exact match')
            : `${money(Math.abs(difference), row.currency)} ${difference > 0 ? tx('eksik', 'short') : tx('fazla', 'over')}`}</p>
        </div>}
      </section>}
      </div>}
      <dl className={`grid grid-cols-2 divide-x divide-line rounded-xl px-1 py-2 text-sm tabular ${payrollPaymentColors[component].badge}`}>
        <div className="px-3"><dt className="text-xs">{tx('Kalan', 'Outstanding')}</dt><dd className="font-bold">{money(remaining, row.currency)}</dd></div>
        <div className="px-3"><dt className="text-xs">{tx('Bu ödeme', 'This payment')}</dt><dd className="font-bold">{Number.isFinite(total) ? money(total, row.currency) : '—'}</dd></div>
      </dl>
      {rates?.date === date && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">{rates.rows.filter(item => new Set([row.currency, ...lines.map(line => line.currency)]).has(item.currency))
        .map(item => <span key={item.currency}>1 {item.currency} = {money(item.rate_try, 'TRY')} ({fmtDate(item.rate_date, lang)})</span>)}</div>}
      {canRound && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="accent-brand" checked={acceptDifference} onChange={event => setAcceptDifference(event.target.checked)} />
        {tx(`Ödemeyi ${money(Math.abs(difference), 'TRY')} ${difference > 0 ? 'eksik' : 'fazla'} olarak kapat`,
          `Close payment ${money(Math.abs(difference), 'TRY')} ${difference > 0 ? 'short' : 'over'}`)}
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
