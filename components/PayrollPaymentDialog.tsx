'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { DateInput } from '@/components/DateInput'
import { Button, Modal, Notice, field } from '@/components/ui'
import { payrollMoney, num, parsePayrollAmount } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { cashPayrollCurrencies, payrollCurrencies, payrollPaymentColors, roundMoney, type Component, type Payroll } from '@/lib/payroll'
import { suggestPayrollCash } from '@/lib/payroll-cash'
import { createClient } from '@/lib/supabase/client'

type Account = { id: number; name: string; kind: string; entities: { name: string } }
type Rate = { currency: string; rate_try: number; rate_date: string }
type Count = { currency: string; counted_on: string; cash_count_lines: { denomination: number; pieces: number }[] }
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

export function PayrollPaymentDialog({ row, component, label, remaining, previousAccount, canSeeCash, advance = false, onClose, onSaved }: {
  row: Payroll; component: Component; label: string; remaining: number; previousAccount?: number
  canSeeCash: boolean; advance?: boolean; onClose: () => void; onSaved: () => void
}) {
  const { lang, tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const cash = component === 'cash'
  const [accounts, setAccounts] = useState<Account[]>([])
  const [defaults, setDefaults] = useState<{ transfer_account_id: number | null; cash_account_id: number | null } | null>(null)
  const [account, setAccount] = useState('')
  const [date, setDate] = useState(today)
  const [parts, setParts] = useState<Record<string, string>>(() => cash ? {} : { [row.currency]: num(remaining) })
  const [transferCurrency, setTransferCurrency] = useState(row.currency)
  const [rates, setRates] = useState<{ date: string; rows: Rate[] } | null>(null)
  const [cashSnapshot, setCashSnapshot] = useState<{ accountId: number; date: string; rows: Count[]; balances: Map<string, number>; failed: boolean } | null>(null)
  const [suggestion, setSuggestion] = useState<ReturnType<typeof suggestPayrollCash> | undefined>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [acceptDifference, setAcceptDifference] = useState(false)
  const requestId = useRef<string | null>(null)
  const codes = cash ? cashPayrollCurrencies : [transferCurrency]
  const options = accounts.filter(a => cash ? a.kind === 'cash'
    : component === 'transfer' ? a.kind !== 'cash'
    : a.kind === 'bank' && a.entities.name === 'Terapi Medya')
  const defaultAccount = options.find(option => option.id === (cash ? defaults?.cash_account_id : defaults?.transfer_account_id))
  const selected = account || (defaultAccount?.id ?? options.find(option => option.id === previousAccount)?.id
    ?? (options.length === 1 ? options[0].id : ''))
  const accountId = Number(selected)
  const snapshot = cashSnapshot?.accountId === accountId && cashSnapshot.date === date ? cashSnapshot : null

  useEffect(() => {
    let live = true
    supabase.from('accounts').select('id,name,kind,entities!inner(name)').eq('active', true).order('name').then(result => {
      if (!live) return
      if (result.error) setError(result.error.message)
      else setAccounts(result.data as unknown as Account[])
    })
    supabase.from('payroll_settings').select('transfer_account_id,cash_account_id').eq('id', 1).single().then(result => {
      if (live && result.data) setDefaults(result.data)
    })
    return () => { live = false }
  }, [supabase])

  useEffect(() => {
    if (!cash || !canSeeCash || !accountId || !date) return
    const controller = new AbortController()
    const { signal } = controller
    const latestCounts = cashPayrollCurrencies.map(currency =>
      supabase.from('cash_counts').select('currency,counted_on,cash_count_lines(denomination,pieces)')
        .eq('account_id', accountId).eq('currency', currency).lte('counted_on', date)
        .order('counted_on', { ascending: false }).order('id', { ascending: false })
        .limit(1).abortSignal(signal).maybeSingle())
    const statements = cashPayrollCurrencies.map(currency =>
      supabase.rpc('account_statement', { p_account: accountId, p_currency: currency, p_from: null, p_to: date })
        .limit(1).abortSignal(signal).maybeSingle<{ balance: number }>())
    const openings = supabase.from('account_openings').select('currency,amount')
      .eq('account_id', accountId).lte('opening_date', date).abortSignal(signal)
    Promise.all([Promise.all(latestCounts), Promise.all(statements), openings]).then(([counts, balances, opening]) => {
      if (signal.aborted) return
      const openingByCurrency = new Map(opening.data?.map(item => [item.currency, Number(item.amount)]))
      setCashSnapshot({
        accountId, date, rows: counts.flatMap(result => result.data ? [result.data as Count] : []),
        balances: new Map(cashPayrollCurrencies.map((currency, index) =>
          [currency, Number(balances[index].data?.balance ?? openingByCurrency.get(currency) ?? 0)])),
        failed: !!opening.error || [...counts, ...balances].some(result => !!result.error),
      })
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
  const tryEquivalent = (currency: string) => {
    if (currency === 'TRY' || !parts[currency]?.trim()) return null
    const amount = parsePayrollAmount(parts[currency])
    const exchange = rate(currency)
    return amount !== null && Number.isFinite(amount) && amount >= 0 && exchange > 0
      ? payrollMoney(roundMoney(amount * exchange), 'TRY') : null
  }
  const equivalentLabel = (currency: string) => {
    const amount = tryEquivalent(currency)
    return amount && <span className="tabular text-[#3e597e]">{amount}</span>
  }
  const baseRate = rate(row.currency)
  const lines = codes.flatMap(currency => parts[currency]?.trim() ? [{ currency, amount: parsePayrollAmount(parts[currency]) }] : [])
  const total = roundMoney(lines.reduce((sum, line) => sum + roundMoney(Number(line.amount) * rate(line.currency) / baseRate), 0))
  const difference = roundMoney(remaining - total)
  const canRound = cash && row.currency === 'TRY' && total > 0 && Math.abs(difference) > 0 && Math.abs(difference) <= 100
  const remainingAfterPayment = canRound && acceptDifference ? 0 : Math.max(0, difference)
  const valid = !!date && date <= today() && !!selected && lines.length > 0 && lines.every(line => line.amount != null
    && Number.isFinite(line.amount) && line.amount > 0 && roundMoney(line.amount) === line.amount)
    && Number.isFinite(total) && total > 0 && (total <= remaining || (canRound && acceptDifference))
  const cashInventory = cashPayrollCurrencies.map(currency => ({
    currency, count: snapshot?.rows.find(row => row.currency === currency),
    balance: snapshot?.balances.get(currency) ?? 0,
  }))
  const suggestionUnavailable = !accountId ? tx('Önce bir kasa seçin.', 'Choose a cash account first.')
    : !date || date > today() ? tx('Geçerli bir ödeme tarihi seçin.', 'Choose a valid payment date.')
      : !snapshot ? tx('Kasa bilgisi yükleniyor…', 'Loading cash account…')
        : snapshot.failed ? tx('Kasa bilgisi alınamadı.', 'Could not load cash account data.')
          : !snapshot.rows.length ? tx('Bu tarihte veya öncesinde kasa sayımı yok.', 'There is no cash count on or before this date.')
            : rates?.date !== date || !(baseRate > 0) ? tx('Ödeme kuru yükleniyor veya bulunamadı.', 'The exchange rate is loading or unavailable.') : null

  function proposeCash() {
    const tryAmount = parts.TRY?.trim() ? parsePayrollAmount(parts.TRY) : 0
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
    setParts({ TRY: parts.TRY ?? '', ...Object.fromEntries((proposed ?? []).map(item => [item.currency, num(item.amount).replace(/,00$/, '')])) })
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
        p_allow_cash_rounding: !advance && canRound && acceptDifference,
        p_advance: advance,
      })
      setBusy(false)
      if (result.error) { setError(result.error.message); return }
      onSaved()
    }}>
      <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-xl tabular sm:grid-cols-3 ${payrollPaymentColors[component].badge}`}>
        <div className="px-3 py-2.5"><dt className="text-xs">{tx('Ödenecek Tutar', 'Amount due')}</dt><dd className="mt-0.5 text-lg font-extrabold text-ink sm:text-xl">{payrollMoney(remaining, row.currency)}</dd></div>
        <div className="border-l border-line px-3 py-2.5"><dt className="text-xs">{tx('Ödeme Toplamı', 'Payment total')}</dt><dd className="mt-0.5 text-lg font-extrabold text-ink sm:text-xl">{Number.isFinite(total) ? payrollMoney(total, row.currency) : '—'}</dd></div>
        <div className="col-span-2 bg-[#efda91] px-3 py-2.5 text-[#483716] sm:col-span-1"><dt className="text-xs">{tx('Kalan Tutar', 'Remaining balance')}</dt><dd className="mt-0.5 text-lg font-extrabold sm:text-xl">{Number.isFinite(remainingAfterPayment) ? payrollMoney(remainingAfterPayment, row.currency) : '—'}</dd></div>
      </dl>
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
          <label className="grid gap-1 text-sm">
            <span className="flex flex-wrap items-baseline justify-between gap-x-2">{tx('Ödeme tutarı', 'Payment amount')}{equivalentLabel(transferCurrency)}</span>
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
          <span className="flex flex-wrap items-baseline justify-between gap-x-2">{currency}{equivalentLabel(currency)}</span>
          <input className={`${field} min-w-0 w-full text-right tabular ${currency === 'TRY' ? 'border-[#e9bba0] bg-[#fff1e7]' : ''}`} inputMode="decimal" value={parts[currency] ?? ''} disabled={busy}
            onChange={event => { setParts(current => ({ ...current, [currency]: event.target.value })); setSuggestion(undefined); setAcceptDifference(false) }} />
        </label>)}
      </div>
      </section>
      {showSuggestion && <section className="space-y-2 rounded-xl border border-[#f0d9ca] bg-[#fff8f3] p-3 text-xs">
        <Button type="button" className="!bg-[#896313]" disabled={busy || !!suggestionUnavailable} onClick={proposeCash}>
          {tx('Döviz Öner', 'Suggest foreign cash')}
        </Button>
        {suggestionUnavailable && <p className="text-gray-600">{suggestionUnavailable}</p>}
        <div className="space-y-1 text-gray-600">
          {cashInventory.filter(row => row.count).map(({ currency, count, balance }) =>
            <p key={currency} className="flex justify-between gap-2 tabular"><span>{tx('Sayım', 'Count')} {fmtDate(count?.counted_on, lang)}</span><span>{payrollMoney(balance, currency)}</span></p>)}
        </div>
        <p className="text-gray-600">{tx('Vereceğiniz TL’yi girin. Öneri, ödeme tarihindeki kuru, o günkü kasa bakiyesini ve o güne kadarki son sayımı kullanır.', 'Enter the TRY you will pay. The suggestion uses the exchange rate and cash balance on the payment date, plus the latest count up to that date.')}</p>
        {suggestion === null && <p className="text-red-700">{row.currency === 'TRY'
          ? tx('Bu kasada farkı 100 TL veya altına indirecek kombinasyon bulunamadı. TL tutarını değiştirin veya başka bir kasa seçin.', 'No combination in this cash account brings the difference within TRY 100. Adjust the TRY amount or choose another account.')
          : tx('Bu kasada kalan tutarı tam karşılayan banknot kombinasyonu bulunamadı.', 'No banknote combination in this cash account matches the remainder exactly.')}</p>}
        {suggestion && <div className="space-y-1 rounded-lg border border-line bg-white px-3 py-2 tabular">
          {suggestion.map(item => <div key={item.currency} className="grid grid-cols-[1fr_auto] gap-x-2">
            <span>{payrollMoney(item.amount, item.currency)}</span><span className="text-right">{payrollMoney(item.equivalent, row.currency)}</span>
            <span className="col-span-2 text-gray-600">{item.notes.map(([note, count]) => `${count} × ${note}`).join(' + ')}</span>
          </div>)}
          {!suggestion.length && <p>{tx('Girdiğiniz TL tutarı yeterli.', 'The TRY amount you entered is sufficient.')}</p>}
          <p className={difference === 0 ? 'text-emerald-800' : 'text-[#854823]'}>{difference === 0
            ? tx('Tutar tam karşılanıyor', 'Exact match')
            : `${payrollMoney(Math.abs(difference), row.currency)} ${difference > 0 ? tx('eksik', 'short') : tx('fazla', 'over')}`}</p>
        </div>}
      </section>}
      </div>}
      {rates?.date === date && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
        {rates.rows.filter(item => lines.some(line => line.currency === item.currency))
          .map(item => <span key={item.currency}>1 {item.currency} = {payrollMoney(item.rate_try, 'TRY')} ({fmtDate(item.rate_date, lang)})</span>)}
      </div>}
      {canRound && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="accent-brand" checked={acceptDifference} onChange={event => setAcceptDifference(event.target.checked)} />
        {tx(`Ödemeyi ${payrollMoney(Math.abs(difference), 'TRY')} ${difference > 0 ? 'eksik' : 'fazla'} olarak kapat`,
          `Close payment ${payrollMoney(Math.abs(difference), 'TRY')} ${difference > 0 ? 'short' : 'over'}`)}
      </label>}
      {Number.isFinite(total) && total > remaining && !canRound && <Notice tone="red">{tx('Girilen toplam kalan borcu aşıyor.', 'The entered amount exceeds the outstanding balance.')}</Notice>}
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button type="submit" disabled={!valid || busy}>{busy ? tx('Kaydediliyor…', 'Saving…') : tx('Ödeme Yap', 'Make Payment')}</Button>
      </div>
    </form>
  </Modal>
}
