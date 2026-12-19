'use client'

import { useEffect, useMemo, useState } from 'react'
import { Wallet } from 'lucide-react'
import { DateInput } from '@/components/DateInput'
import { Button, Card, field } from '@/components/ui'
import { TINT, money, num, parseAmount } from '@/lib/format'
import { createClient } from '@/lib/supabase/client'

type Tx = (tr: string, en: string) => string
export type PaymentBalance = { currency: string; remaining: number | null }
const today = () => new Date().toLocaleDateString('sv-SE')

/** Tahsilat ekle: the database allocates it to open orders, oldest due date first. */
export function PaymentForm({ tx, companyId, balances, selection, embedded = false, onCancel, onSaved }: {
  tx: Tx; companyId: number; balances: PaymentBalance[]; embedded?: boolean; onCancel: () => void; onSaved: (text: string) => void
  selection?: { ids: number[]; currency: string; amount: number }
}) {
  const supabase = useMemo(() => createClient(), [])
  const [accounts, setAccounts] = useState<{ id: number; name: string; currency: string }[]>([])
  const [date, setDate] = useState(today())
  const [accountId, setAccountId] = useState('')
  const currencies = balances.map(balance => balance.currency)
  const openBalances = balances.filter(balance => Number(balance.remaining) > 0)
  const defaultAmount = (code: string) => {
    const balance = openBalances.find(balance => balance.currency === code)
    return balance ? num(balance.remaining) : ''
  }
  const [currency, setCurrency] = useState(() => selection?.currency
    ?? (openBalances.some(balance => balance.currency === 'TRY') ? 'TRY' : openBalances[0]?.currency ?? 'TRY'))
  const [amount, setAmount] = useState(() => defaultAmount(currency))
  const [notes, setNotes] = useState('')
  const [auto, setAuto] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [foreign, setForeign] = useState(false)
  const [receivedCurrency, setReceivedCurrency] = useState('GBP')
  const [receivedAmount, setReceivedAmount] = useState('')
  const [rateText, setRateText] = useState('')
  const [rateTouched, setRateTouched] = useState(false)
  const [closeFull, setCloseFull] = useState(false)
  const debtCurrency = selection?.currency ?? currency
  const received = parseAmount(receivedAmount)
  const rate = parseAmount(rateText)
  const credit = received && rate ? Math.round(received * rate * 100) / 100 : null
  // What is being paid off: the selected orders, or (Tahsilat +) the whole open balance in that currency.
  const target = selection ? selection.amount : Number(openBalances.find(b => b.currency === debtCurrency)?.remaining ?? 0)
  const applied = closeFull && target > 0 ? target : credit
  const effectiveRate = applied && received ? applied / received : null
  const fmtRate = (v: number) => new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(v)

  function changeCurrency(next: string) {
    if (next === currency) return
    setCurrency(next)
    setAmount(defaultAmount(next))
  }

  // Default rate: the day's rates (TRY per unit) as received currency → debt currency.
  useEffect(() => {
    if (!foreign || rateTouched) return
    let live = true
    const codes = [receivedCurrency, debtCurrency].filter(c => c !== 'TRY')
    supabase.from('exchange_rates').select('currency, rate_try, rate_date').in('currency', codes).lte('rate_date', date)
      .order('rate_date', { ascending: false }).limit(20).then(({ data }) => {
        if (!live) return
        const tryOf = (c: string) => c === 'TRY' ? 1 : Number(data?.find(r => r.currency === c)?.rate_try ?? 0)
        const from = tryOf(receivedCurrency), to = tryOf(debtCurrency)
        setRateText(from && to ? new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 4, useGrouping: false }).format(from / to) : '')
      })
    return () => { live = false }
  }, [supabase, foreign, rateTouched, receivedCurrency, debtCurrency, date])

  useEffect(() => {
    supabase.from('accounts').select('id, name, currency').eq('active', true).order('id')
      .then(({ data }) => setAccounts(data ?? []))
  }, [supabase])

  async function saveForeign() {
    if (!accountId) return setError(tx('Hesap seçin.', 'Choose an account.'))
    if (!received || received <= 0) return setError(tx('Gelen tutarı yazın.', 'Enter the amount received.'))
    if (!rate || rate <= 0) return setError(tx('Kuru yazın.', 'Enter the rate.'))
    if (receivedCurrency === debtCurrency) return setError(tx('Gelen para birimi borç para biriminden farklı olmalı.', 'The received currency must differ from the debt currency.'))
    setSaving(true)
    setError('')
    const { error } = await supabase.rpc('record_foreign_payment', {
      p_company: companyId, p_account: Number(accountId), p_date: date, p_currency: debtCurrency,
      p_order_ids: selection?.ids ?? null, p_received_currency: receivedCurrency, p_received_amount: received,
      p_rate: rate, p_close_full: closeFull && target > 0, p_notes: notes.trim() || null,
    })
    setSaving(false)
    if (error) return setError(error.message.startsWith('Order balances changed')
      ? tx('Sipariş bakiyeleri değişti. Müşteri kartını yenileyip yeniden seçin.', 'Order balances changed. Refresh the customer card and select again.')
      : error.message)
    onSaved(tx(`${money(received, receivedCurrency)} tahsil edildi; borçtan ${money(applied, debtCurrency)} düşüldü.`,
      `${money(received, receivedCurrency)} received; ${money(applied, debtCurrency)} taken off the debt.`))
  }

  async function save() {
    if (saving) return
    if (foreign) return saveForeign()
    const value = selection?.amount ?? parseAmount(amount)
    if (!accountId) return setError(tx('Hesap seçin.', 'Choose an account.'))
    if (value === null || Number.isNaN(value) || value <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    setSaving(true)
    setError('')
    if (selection) {
      const { error } = await supabase.rpc('record_selected_order_payment', {
        p_company: companyId, p_account: Number(accountId), p_date: date, p_currency: selection.currency,
        p_total: value, p_order_ids: selection.ids, p_notes: notes.trim() || null,
      })
      setSaving(false)
      if (error) return setError(error.message.startsWith('Order balances changed')
        ? tx('Sipariş bakiyeleri değişti. Müşteri kartını yenileyip yeniden seçin.', 'Order balances changed. Refresh the customer card and select again.')
        : error.message)
      onSaved(tx(money(value, currency) + ' seçili siparişlere işlendi.', money(value, currency) + ' applied to the selected orders.'))
      return
    }
    const { data, error } = await supabase.from('payments')
      .insert({
        company_id: companyId, account_id: Number(accountId), payment_date: date, currency, amount: value,
        notes: notes.trim() || null, auto_allocate: auto
      })
      .select('id').single()
    if (error) { setSaving(false); return setError(error.message) }
    const { data: left } = await supabase.from('payment_unallocated').select('unallocated').eq('payment_id', data.id).single()
    setSaving(false)
    const adv = Number(left?.unallocated ?? 0)
    onSaved(adv > 0.05
      ? tx(`${money(value, currency)} tahsilat kaydedildi. ${money(value - adv, currency)} açık siparişlere dağıtıldı, ${money(adv, currency)} avans olarak kaldı.`,
        `${money(value, currency)} payment saved. ${money(value - adv, currency)} was applied to open orders, ${money(adv, currency)} stays as an advance.`)
      : tx(`${money(value, currency)} tahsilat kaydedildi ve açık siparişlere dağıtıldı.`, `${money(value, currency)} payment saved and applied to open orders.`))
  }

  const content = <>
      <div className={embedded ? "grid gap-3 sm:grid-cols-2" : "grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5"}>
        <label className="text-xs font-semibold">{tx('Tarih', 'Date')}
          <DateInput value={date} onChange={e => setDate(e.target.value)} className={`${field} w-full mt-1`} />
        </label>
        <label className="text-xs font-semibold">{tx('Hesap', 'Account')}
          <select value={accountId} onChange={e => {
            setAccountId(e.target.value)
            const a = accounts.find(x => String(x.id) === e.target.value)
            if (!selection && a && a.currency !== 'TRY') changeCurrency(a.currency)
          }} className={`${field} w-full mt-1`}>
            <option value="">{tx('Seçin', 'Choose')}</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">{tx('Para birimi', 'Currency')}
          <select value={currency} disabled={Boolean(selection)} onChange={e => changeCurrency(e.target.value)} className={`${field} w-full mt-1`}>
            {[...new Set(['TRY', ...currencies, 'USD', 'EUR', 'GBP', 'AED'])].map(c => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">{foreign ? tx('Borçtan düşülecek', 'Taken off the debt') : tx('Tutar', 'Amount')}
          <input inputMode="decimal" readOnly={Boolean(selection) || foreign} value={foreign ? (applied !== null ? num(applied) : '') : selection ? num(selection.amount) : amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} w-full mt-1 text-right tabular`} />
        </label>
        <label className="text-xs font-semibold">{tx('Not', 'Note')}
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={tx('ör. havale, dekont no', 'e.g. transfer, receipt no')} className={`${field} w-full mt-1`} />
        </label>
      </div>
      <div className={embedded ? "mt-3 grid gap-3 sm:grid-cols-2" : "grid gap-3 px-4 pb-3 sm:grid-cols-2 lg:grid-cols-5"}>
        <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-5">
          <input type="checkbox" checked={foreign} onChange={e => { setForeign(e.target.checked); setRateTouched(false) }} />
          {tx('Başka para biriminde alındı', 'Received in another currency')}
        </label>
        {foreign && <>
          <label className="text-xs font-semibold">{tx('Gelen para birimi', 'Received currency')}
            <select value={receivedCurrency} onChange={e => { setReceivedCurrency(e.target.value); setRateTouched(false) }} className={`${field} w-full mt-1`}>
              {['GBP', 'EUR', 'USD', 'AED', 'TRY'].filter(c => c !== debtCurrency).map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold">{tx('Gelen tutar', 'Amount received')}
            <input inputMode="decimal" value={receivedAmount} onChange={e => setReceivedAmount(e.target.value)} placeholder="0,00" className={`${field} w-full mt-1 text-right tabular`} />
          </label>
          <label className="text-xs font-semibold">{tx(`Kur (${debtCurrency})`, `Rate (${debtCurrency})`)}
            <input inputMode="decimal" value={rateText} onChange={e => { setRateText(e.target.value); setRateTouched(true) }} placeholder="0,0000" className={`${field} w-full mt-1 text-right tabular`} />
          </label>
          <div className="self-end pb-1 text-xs text-gray-600 sm:col-span-2 lg:col-span-2">
            {applied !== null && received ? <>
              <p className="font-semibold text-ink">{closeFull && target > 0
                ? tx(`Kesilen kur: 1 ${receivedCurrency} = ${fmtRate(effectiveRate!)} ${debtCurrency} (tam kapatma)`, `Applied rate: 1 ${receivedCurrency} = ${fmtRate(effectiveRate!)} ${debtCurrency} (full close)`)
                : tx(`Kesilen kur: 1 ${receivedCurrency} = ${fmtRate(rate!)} ${debtCurrency}`, `Applied rate: 1 ${receivedCurrency} = ${fmtRate(rate!)} ${debtCurrency}`)}</p>
              <p>{tx(`Borçtan düşülecek: ${money(applied, debtCurrency)}`, `Taken off the debt: ${money(applied, debtCurrency)}`)}</p>
              {target > 0 && <p>{applied < target - 0.05
                ? tx(`${selection ? 'Seçili siparişlerde' : 'Müşteride'} ${money(target - applied, debtCurrency)} borç kalır.`, `${money(target - applied, debtCurrency)} stays open.`)
                : applied > target + 0.05
                  ? tx(`${money(applied - target, debtCurrency)} avans olarak kalır.`, `${money(applied - target, debtCurrency)} stays as an advance.`)
                  : tx('Borç kapanır.', 'The debt is closed.')}</p>}
            </> : tx('Tutar ve kuru yazınca karşılığı hesaplanır.', 'The equivalent is calculated from the amount and rate.')}
          </div>
          {target > 0 && <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-5">
            <input type="checkbox" checked={closeFull} onChange={e => setCloseFull(e.target.checked)} />
            {selection
              ? tx(`Seçili siparişleri tam kapat (${money(target, debtCurrency)} düşülür, kur farkı yok sayılır)`,
                `Close the selected orders fully (${money(target, debtCurrency)} is taken off; the currency difference is ignored)`)
              : tx(`Tüm ${debtCurrency} borcunu tam kapat (${money(target, debtCurrency)} düşülür, kur farkı yok sayılır)`,
                `Close the whole ${debtCurrency} debt (${money(target, debtCurrency)} is taken off; the currency difference is ignored)`)}
          </label>}
        </>}
      </div>
      <div className={embedded ? "mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3" : "flex flex-wrap items-center gap-3 px-4 pb-4"}>
        {!selection && !foreign && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />
          {tx('Açık siparişlere otomatik dağıt (en eski vadeden başlayarak)', 'Apply to open orders automatically (oldest due date first)')}
        </label>}
        {!selection && !foreign && !auto && <span className="text-xs text-muted">{tx('Dağıtılmazsa avans olarak kalır.', 'If not applied, it stays as an advance.')}</span>}
        {error && <span className="text-sm text-red-500">{error}</span>}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
          <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>
        </div>
      </div>
  </>

  return embedded ? content : <Card title={tx('Tahsilat ekle', 'Add payment')} icon={<Wallet size={16} color="color-mix(in srgb, #16A34A var(--im), #fff)" />} tint={TINT.payments}>{content}</Card>
}
