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
  const received = parseAmount(receivedAmount)
  const rate = selection && received && received > 0 ? selection.amount / received : null

  function changeCurrency(next: string) {
    if (next === currency) return
    setCurrency(next)
    setAmount(defaultAmount(next))
  }

  useEffect(() => {
    supabase.from('accounts').select('id, name, currency').eq('active', true).order('id')
      .then(({ data }) => setAccounts(data ?? []))
  }, [supabase])

  async function save() {
    if (saving) return
    const value = selection?.amount ?? parseAmount(amount)
    if (!accountId) return setError(tx('Hesap seçin.', 'Choose an account.'))
    if (value === null || Number.isNaN(value) || value <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    setSaving(true)
    setError('')
    if (selection && foreign && (!received || received <= 0)) { setSaving(false); return setError(tx('Gelen tutarı yazın.', 'Enter the amount received.')) }
    if (selection) {
      const common = {
        p_company: companyId, p_account: Number(accountId), p_date: date, p_currency: selection.currency,
        p_total: value, p_order_ids: selection.ids, p_notes: notes.trim() || null,
      }
      const { error } = foreign
        ? await supabase.rpc('record_selected_order_payment_fx', { ...common, p_received_currency: receivedCurrency, p_received_amount: received })
        : await supabase.rpc('record_selected_order_payment', common)
      setSaving(false)
      if (error) return setError(error.message.startsWith('Order balances changed')
        ? tx('Sipariş bakiyeleri değişti. Müşteri kartını yenileyip yeniden seçin.', 'Order balances changed. Refresh the customer card and select again.')
        : error.message)
      onSaved(foreign
        ? tx(`${money(value, currency)} seçili siparişlere işlendi; hesaba ${money(received, receivedCurrency)} olarak girdi.`,
          `${money(value, currency)} applied to the selected orders; ${money(received, receivedCurrency)} entered the account.`)
        : tx(money(value, currency) + ' seçili siparişlere işlendi.', money(value, currency) + ' applied to the selected orders.'))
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
        <label className="text-xs font-semibold">{tx('Tutar', 'Amount')}
          <input inputMode="decimal" readOnly={Boolean(selection)} value={selection ? num(selection.amount) : amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} w-full mt-1 text-right tabular`} />
        </label>
        <label className="text-xs font-semibold">{tx('Not', 'Note')}
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={tx('ör. havale, dekont no', 'e.g. transfer, receipt no')} className={`${field} w-full mt-1`} />
        </label>
      </div>
      {selection && <div className={embedded ? "mt-3 grid gap-3 sm:grid-cols-2" : "grid gap-3 px-4 pb-3 sm:grid-cols-2 lg:grid-cols-5"}>
        <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-5">
          <input type="checkbox" checked={foreign} onChange={e => setForeign(e.target.checked)} />
          {tx('Başka para biriminde alındı', 'Received in another currency')}
        </label>
        {foreign && <>
          <label className="text-xs font-semibold">{tx('Gelen para birimi', 'Received currency')}
            <select value={receivedCurrency} onChange={e => setReceivedCurrency(e.target.value)} className={`${field} w-full mt-1`}>
              {['GBP', 'EUR', 'USD', 'AED', 'TRY'].filter(c => c !== selection.currency).map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold">{tx('Gelen tutar', 'Amount received')}
            <input inputMode="decimal" value={receivedAmount} onChange={e => setReceivedAmount(e.target.value)} placeholder="0,00" className={`${field} w-full mt-1 text-right tabular`} />
          </label>
          <p className="self-end pb-2 text-xs text-gray-600 sm:col-span-2 lg:col-span-3">
            {rate ? tx(`Kur: 1 ${receivedCurrency} = ${num(rate)} ${selection.currency}. Siparişler ${money(selection.amount, selection.currency)} ile kapanır, hesaba ${money(received, receivedCurrency)} girer.`,
              `Rate: 1 ${receivedCurrency} = ${num(rate)} ${selection.currency}. Orders close with ${money(selection.amount, selection.currency)}; ${money(received, receivedCurrency)} enters the account.`)
              : tx('Gelen tutarı yazınca kur hesaplanır.', 'The rate is calculated once you enter the amount received.')}
          </p>
        </>}
      </div>}
      <div className={embedded ? "mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3" : "flex flex-wrap items-center gap-3 px-4 pb-4"}>
        {!selection && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />
          {tx('Açık siparişlere otomatik dağıt (en eski vadeden başlayarak)', 'Apply to open orders automatically (oldest due date first)')}
        </label>}
        {!selection && !auto && <span className="text-xs text-muted">{tx('Dağıtılmazsa avans olarak kalır.', 'If not applied, it stays as an advance.')}</span>}
        {error && <span className="text-sm text-red-500">{error}</span>}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
          <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>
        </div>
      </div>
  </>

  return embedded ? content : <Card title={tx('Tahsilat ekle', 'Add payment')} icon={<Wallet size={16} color="#16A34A" />} tint={TINT.payments}>{content}</Card>
}
