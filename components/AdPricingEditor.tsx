'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button, Modal, Notice, field } from '@/components/ui'
import { num, parseAmount } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'

export function AdPricingEditor({ subscription, onClose, onSaved }: {
  subscription: {
    id: number; company_id: number; currency: string
    companies: { name: string }; services: { name: string }
    ads_pricing: 'commission' | 'fixed_fee' | null
    ratio: number | null; min_fee: number | null; unit_price: number | null
  }
  onClose: () => void; onSaved: () => void
}) {
  const { tx } = useLang()
  const [pricing, setPricing] = useState(subscription.ads_pricing ?? 'commission')
  const [ratio, setRatio] = useState(subscription.ratio == null ? '' : num(Number(subscription.ratio) * 100))
  const [minFee, setMinFee] = useState(subscription.min_fee == null ? '' : num(subscription.min_fee))
  const [fixedFee, setFixedFee] = useState(subscription.unit_price == null ? '' : num(subscription.unit_price))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return <Modal title={tx('Reklam fiyatlamasını düzenle', 'Edit ad pricing')} onClose={() => { if (!busy) onClose() }}>
    <form className="space-y-3" onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      const rate = parseAmount(ratio)
      const minimum = minFee.trim() ? parseAmount(minFee) : 0
      const fixed = parseAmount(fixedFee)
      if (pricing === 'commission' && (rate == null || !Number.isFinite(rate) || rate < 0 || rate >= 100
        || minimum == null || !Number.isFinite(minimum) || minimum < 0)) {
        return setError(tx('Oran 0 ile 100 arasında, minimum ücret sıfır veya daha büyük olmalı.', 'Enter a rate from 0 to below 100 and a non-negative minimum fee.'))
      }
      if (pricing === 'fixed_fee' && (fixed == null || !Number.isFinite(fixed) || fixed <= 0)) {
        return setError(tx('Sabit ücret sıfırdan büyük olmalı.', 'The fixed fee must be greater than zero.'))
      }
      setBusy(true)
      setError('')
      const result = await createClient().from('subscriptions').update({
        ads_pricing: pricing,
        ratio: pricing === 'commission' && rate !== null ? rate / 100 : null,
        min_fee: pricing === 'commission' ? minimum : null,
        unit_price: pricing === 'fixed_fee' ? fixed : null,
      }).eq('id', subscription.id).select('id').single()
      setBusy(false)
      if (result.error) { setError(result.error.message); return }
      onSaved()
    }}>
      <p className="text-sm"><Link href={`/musteriler/${subscription.company_id}`} className="font-semibold hover:underline">{subscription.companies.name}</Link> · {subscription.services.name}</p>
      <label className="grid gap-1 text-sm">{tx('Fiyatlama', 'Pricing')}
        <select className={field} value={pricing} disabled={busy} onChange={event => setPricing(event.target.value === 'fixed_fee' ? 'fixed_fee' : 'commission')}>
          <option value="commission">{tx('Komisyon', 'Commission')}</option>
          <option value="fixed_fee">{tx('Sabit aylık ücret', 'Fixed monthly fee')}</option>
        </select>
      </label>
      {pricing === 'commission' ? <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">{tx('Komisyon oranı (%)', 'Commission rate (%)')}
          <input className={field} inputMode="decimal" value={ratio} disabled={busy} required onChange={event => setRatio(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">{tx('Minimum ücret', 'Minimum fee')} ({subscription.currency})
          <input className={field} inputMode="decimal" value={minFee} disabled={busy} onChange={event => setMinFee(event.target.value)} />
        </label>
      </div> : <label className="grid gap-1 text-sm">{tx('Sabit aylık ücret', 'Fixed monthly fee')} ({subscription.currency})
        <input className={field} inputMode="decimal" value={fixedFee} disabled={busy} required onChange={event => setFixedFee(event.target.value)} />
      </label>}
      <p className="text-xs text-muted">{tx('Yeni fiyat, henüz borçlandırılmamış bütçe kayıtlarının ücretine uygulanır.', 'The new price applies to budget entries that have yet to be billed.')}</p>
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button type="submit" disabled={busy}>{tx('Kaydet', 'Save')}</Button>
      </div>
    </form>
  </Modal>
}
