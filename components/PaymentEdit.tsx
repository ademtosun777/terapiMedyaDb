'use client'

import { DateInput } from '@/components/DateInput'

import { useEffect, useMemo, useState } from 'react'
import { Wallet } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useLang } from '@/lib/i18n'
import { TINT, money, num, parseAmount } from '@/lib/format'
import { Button, Modal, Notice, field } from '@/components/ui'

// Edit or delete one payment. App payments are re-spread over the orders (debt and balances
// follow); old Sheets payments only take date, account and note (they never changed debt).

type Payment = { id: number; company_id: number; payment_date: string; currency: string; amount: number
  account_id: number | null; notes: string | null; is_legacy: boolean; payment_allocations: { is_manual: boolean }[] }

export function PaymentEdit({ id, canDelete, deleteOnly = false, onClose, onSaved }: {
  id: number; canDelete: boolean; deleteOnly?: boolean; onClose: () => void; onSaved: (text: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const { tx } = useLang()
  const [p, setP] = useState<Payment | null>(null)
  const [accounts, setAccounts] = useState<{ id: number; name: string }[]>([])
  const [date, setDate] = useState('')
  const isSelectedPayment = p?.payment_allocations.some(allocation => allocation.is_manual) ?? false
  const [currency, setCurrency] = useState('TRY')
  const [amount, setAmount] = useState('')
  const [account, setAccount] = useState('')
  const [notes, setNotes] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('payments').select('id, company_id, payment_date, currency, amount, account_id, notes, is_legacy, payment_allocations(is_manual)').eq('id', id).single()
      .then(({ data }) => {
        if (!data) return
        const x = data as Payment
        setP(x); setDate(x.payment_date); setCurrency(x.currency); setAmount(num(x.amount))
        setAccount(x.account_id ? String(x.account_id) : ''); setNotes(x.notes ?? '')
      })
    supabase.from('accounts').select('id, name').eq('active', true).order('sort_order').then(({ data }) => setAccounts(data ?? []))
  }, [supabase, id])

  async function save() {
    if (!p) return
    const v = parseAmount(amount)
    if (v === null || Number.isNaN(v) || v <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    if (!p.is_legacy && !account) return setError(tx('Hesap seçin.', 'Choose an account.'))
    setSaving(true); setError('')
    const { data, error } = await supabase.rpc('update_payment', { p_id: p.id, p_date: date, p_currency: currency, p_amount: v,
      p_account: account ? Number(account) : null, p_notes: notes })
    setSaving(false)
    if (error) return setError(error.message)
    const adv = Number(data ?? 0)
    onSaved(p.is_legacy || isSelectedPayment ? tx('Tahsilat güncellendi.', 'Payment updated.')
      : adv > 0.05 ? tx(`Tahsilat güncellendi, borç yeniden hesaplandı. ${money(adv, currency)} avans olarak kaldı.`, `Payment updated and the balance recalculated. ${money(adv, currency)} stays as an advance.`)
        : tx('Tahsilat güncellendi, borç yeniden hesaplandı.', 'Payment updated and the balance recalculated.'))
  }

  async function remove() {
    if (!p || !canDelete || p.is_legacy || saving) return
    setSaving(true); setError('')
    const { error } = await supabase.rpc('delete_payment', { p_id: p.id })
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(tx(`${money(p.amount, p.currency)} tahsilat silindi, borç yeniden hesaplandı.`, `${money(p.amount, p.currency)} payment deleted, balance recalculated.`))
  }

  if (deleteOnly) return (
    <Modal title={tx('Tahsilatı sil', 'Delete payment')} onClose={() => { if (!saving) onClose() }}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button variant="danger" onClick={remove} disabled={saving || !p || !canDelete || p.is_legacy}>{tx('Evet, sil', 'Yes, delete')}</Button>
      </div>}>
      {p && <p className="text-sm font-semibold">{money(p.amount, p.currency)}</p>}
      <p className="text-sm text-gray-600">{p?.is_legacy ? tx('İçe aktarılan eski tahsilatlar silinemez.', 'Imported legacy payments cannot be deleted.')
        : tx('Silme işlemi geri alınamaz. Müşteri borcu ve hesap bakiyesi yeniden hesaplanır.', 'This action cannot be undone. The customer debt and account balance will be recalculated.')}</p>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )

  const input = `${field} w-full mt-1`
  return (
    <Modal title={tx('Tahsilatı düzenle', 'Edit payment')} icon={<Wallet size={16} color="color-mix(in srgb, #16A34A var(--im), #fff)" />} tint={TINT.payments} onClose={onClose}
      footer={<div className="w-full flex items-center gap-2">
        {canDelete && p && !p.is_legacy && (confirmDelete
          ? <><span className="text-xs text-red-600">{tx('Silinsin mi? Geri alınamaz.', 'Delete? This cannot be undone.')}</span>
              <Button variant="danger" onClick={remove} disabled={saving}>{tx('Evet, sil', 'Yes, delete')}</Button></>
          : <button onClick={() => setConfirmDelete(true)} className="text-sm text-red-500 hover:underline">{tx('Sil', 'Delete')}</button>)}
        <div className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
          <Button onClick={save} disabled={saving || !p}>{saving ? '…' : tx('Kaydet', 'Save')}</Button></div>
      </div>}>
      {!p ? <p className="text-sm text-muted">{tx('Yükleniyor…', 'Loading…')}</p> : <>
        {p.is_legacy && <Notice>{tx('Bu tahsilat Google Sheets’ten geldi. Borç sipariş bazında taşındığı için tutarı ve para birimi değiştirilemez, silinemez; tarih, hesap ve not düzeltilebilir.',
          'This payment came from Google Sheets. The debt was carried per order, so its amount and currency cannot change and it cannot be deleted; date, account and note can.')}</Notice>}
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold">{tx('Tarih', 'Date')}<DateInput value={date} onChange={e => setDate(e.target.value)} className={input} /></label>
          <label className="text-xs font-semibold">{tx('Hesap', 'Account')}{!p.is_legacy && ' *'}
            <select value={account} onChange={e => setAccount(e.target.value)} className={input}>
              <option value="">{p.is_legacy ? '—' : tx('Seçin', 'Choose')}</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label className="text-xs font-semibold">{tx('Para birimi', 'Currency')}
            <select value={currency} onChange={e => setCurrency(e.target.value)} disabled={p.is_legacy || isSelectedPayment} className={input}>
              {['TRY', 'USD', 'EUR', 'GBP', 'AED'].map(c => <option key={c}>{c}</option>)}</select></label>
          <label className="text-xs font-semibold">{tx('Tutar', 'Amount')}
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} disabled={p.is_legacy || isSelectedPayment} className={`${input} text-right tabular`} /></label>
        </div>
        <label className="text-xs font-semibold block">{tx('Not', 'Note')}<input value={notes} onChange={e => setNotes(e.target.value)} className={input} /></label>
        {isSelectedPayment && <p className="text-[11px] text-muted">{tx('Seçili siparişlere yapılan dağıtım korunur. Tarihi, hesabı ve notu düzeltebilirsiniz.', 'Selected order allocations are kept. You can edit the date, account and note.')}</p>}
        {!p.is_legacy && !isSelectedPayment && <p className="text-[11px] text-muted">{tx('Kaydedince tahsilat açık siparişlere en eskiden başlayarak yeniden dağıtılır; borç ve raporlar güncellenir.',
          'On save the payment is spread again over open orders, oldest first; balance and reports update.')}</p>}
        {error && <Notice tone="red">{error}</Notice>}
      </>}
    </Modal>
  )
}
