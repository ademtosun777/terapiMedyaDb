'use client'

import { DateInput } from '@/components/DateInput'

import { useEffect, useMemo, useState } from 'react'
import { ClipboardList, Pencil, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useLang } from '@/lib/i18n'
import { money, monthLabel, num, parseAmount } from '@/lib/format'
import { EquivalentBox, PaymentModes, rateInput, receivedOptions, useDayRate } from '@/components/ForeignPayment'
import { Button, Card, Modal, Notice, field } from '@/components/ui'

export type CollectionMethod = 'withholding' | 'invoiced' | 'cash'
type Method = CollectionMethod
type Part = 'ads' | 'remainder' | 'cash'
type Plan = {
  id: number; period: string; entity_id: number; ad_amount: number; remainder_amount: number
  remainder_method: Method; remaining: number; ad_paid: number; remainder_paid: number
  cash_amount: number; cash_paid: number; normal_target: number | null; ad_target: number
  descriptions: Partial<Record<Part, string | null>>
  vat_on_top: boolean   // orders without VAT: the invoiced amounts are stored excluding VAT, the customer pays the VAT on top
}
type Tx = ReturnType<typeof useLang>['tx']

const cents = (amount: number) => Math.round(amount * 100) / 100
const VAT: Record<Method, number> = { withholding: 1.14, invoiced: 1.2, cash: 1 }
const partMethod = (plan: Plan, part: Part): Method => part === 'ads' ? 'withholding' : part === 'cash' ? 'cash' : plan.remainder_method
/** What the customer hands over for an amount of the plan. */
const collected = (plan: Plan, part: Part, amount: number) => plan.vat_on_top ? cents(Number(amount) * VAT[partMethod(plan, part)]) : Number(amount)

export function collectionMethodLabel(method: CollectionMethod, tx: Tx) {
  switch (method) {
    case 'withholding': return tx('%14 tevkifatlı', '14% after withholding')
    case 'invoiced': return tx('%20 faturalı', '20% VAT invoice')
    case 'cash': return tx('Elden tahsilat', 'Cash collection')
  }
}

export function collectionPartLabel(part: Part, method: Method, tx: Tx) {
  if (part === 'ads') return tx('Dijital Reklam Yönetimi', 'Digital Ad Management')
  return part === 'cash' || method === 'cash'
    ? tx('Dijital pazarlama ve danışmanlık', 'Digital marketing and consulting')
    : tx('Web sitesi optimizasyon, Dijital Pazarlama ve Danışmanlık', 'Website optimization, digital marketing and consulting')
}

export function CustomerCollectionPlans({ companyId, revision, adding, onCloseAdd, onPayment }: {
  companyId: number; revision: number; adding: boolean; onCloseAdd: () => void; onPayment: (message: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const { tx, lang } = useLang()
  const [plans, setPlans] = useState<Plan[]>([])
  const [entities, setEntities] = useState<Record<number, string>>({})
  const [editing, setEditing] = useState<Plan | null>(null)
  const [planRevision, setPlanRevision] = useState(0)
  const [error, setError] = useState('')
  const [receiving, setReceiving] = useState<{ plan: Plan; part: Part; limit: number } | null>(null)
  const [deleting, setDeleting] = useState<Plan | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [removing, setRemoving] = useState(false)

  useEffect(() => {
    let live = true
    Promise.all([
      supabase.from('collection_plan_overview').select('*').eq('company_id', companyId).order('period', { ascending: false }).limit(12),
      supabase.from('entities').select('id,name'),
    ]).then(([history, firms]) => {
      if (!live) return
      setError(history.error?.message ?? firms.error?.message ?? '')
      setPlans((history.data ?? []) as Plan[])
      setEntities(Object.fromEntries((firms.data ?? []).map(firm => [firm.id, firm.name])))
    })
    return () => { live = false }
  }, [companyId, revision, planRevision, supabase])

  async function removePlan() {
    if (!deleting || removing) return
    setRemoving(true)
    const { error } = await supabase.rpc('delete_collection_plan', { p_plan: deleting.id })
    setRemoving(false)
    if (error) return setDeleteError(error.message === 'Plan has linked collections'
      ? tx('Bu plana bağlı tahsilat bulunduğu için plan silinemiyor.', 'This plan has linked collections and cannot be deleted.')
      : error.message)
    setDeleting(null)
    setPlanRevision(value => value + 1)
  }

  const closeEditor = () => { setEditing(null); onCloseAdd() }

  return <>
    {error && <Notice tone="red">{error}</Notice>}
    {plans.length > 0 && <Card title={tx('Tahsilat planı', 'Collection plan')} icon={<ClipboardList size={16} className="text-brand" />}>
    {plans.map((plan, index) => <details key={plan.id} open={index === 0} className="group border-t border-line px-4 py-2 text-sm">
      <summary className="cursor-pointer rounded-lg font-semibold">
        <span className="inline-flex w-[calc(100%-1rem)] flex-wrap items-center gap-x-2 gap-y-1 align-middle">
          <span>{monthLabel(plan.period, lang)}</span>
          <span className="text-xs font-normal text-gray-600 group-open:hidden">
            · {money(collected(plan, 'ads', plan.ad_amount))} ({tx('%14 tevkifatlı', '14% withholding')})
            {' · '}{money(collected(plan, 'remainder', plan.remainder_amount))} ({plan.normal_target === null ? collectionMethodLabel(plan.remainder_method, tx) : tx('%20 fatura', '20% invoice')})
            {plan.normal_target !== null && <> · {money(plan.cash_amount)} ({tx('Manuel', 'Manual')})</>}
          </span>
          <span className="hidden text-xs font-normal text-gray-600 group-open:inline">· {entities[plan.entity_id]} · {tx('Dönem bakiyesi', 'Period balance')} {money(plan.remaining)}</span>
          <span className="ml-auto hidden items-center gap-1 group-open:inline-flex">
            <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-brand-soft hover:text-brand"
              aria-label={tx('Planı düzenle', 'Edit plan')} title={tx('Planı düzenle', 'Edit plan')}
              onClick={event => { event.preventDefault(); setEditing(plan) }}><Pencil size={15} /></button>
            <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-red-700"
              aria-label={tx('Planı sil', 'Delete plan')} title={tx('Planı sil', 'Delete plan')}
              onClick={event => { event.preventDefault(); setDeleteError(''); setDeleting(plan) }}><Trash2 size={15} /></button>
          </span>
        </span>
      </summary>
      <div className="mt-2 grid gap-2 md:grid-cols-3">
        {(['ads', 'remainder', 'cash'] as const).filter(part => part !== 'cash' || plan.normal_target !== null).map(part => {
          const amount = Number(part === 'ads' ? plan.ad_amount : part === 'cash' ? plan.cash_amount : plan.remainder_amount)
          const paid = Number(part === 'ads' ? plan.ad_paid : part === 'cash' ? plan.cash_paid : plan.remainder_paid)
          const limit = Math.max(0, Math.min(Number(plan.remaining), Math.round((amount - paid) * 100) / 100))
          const gross = collected(plan, part, amount)
          return <div key={part} className="rounded-xl border border-line bg-bg px-3 py-2">
            <p className="font-semibold">{plan.descriptions?.[part] ?? collectionPartLabel(part, plan.remainder_method, tx)}</p>
            <p className="text-xs text-gray-600">{collectionMethodLabel(partMethod(plan, part), tx)}</p>
            <p className="mt-1 font-bold tabular">{money(gross)}</p>
            {gross !== amount && <p className="text-xs text-gray-600">{tx('KDV hariç, borçtan düşen', 'Excl. VAT, taken off the debt')} {money(amount)}</p>}
            {paid > 0 && <p className="text-xs text-gray-600">{tx('Plandan tahsil edilen', 'Collected through plan')} {money(paid)}</p>}
            {limit > 0 && <Button variant="ghost" className="mt-1" onClick={() => setReceiving({ plan, part, limit })}>{tx('Tahsilat gir', 'Record payment')}</Button>}
          </div>
        })}
      </div>
    </details>)}
    </Card>}
    {deleting && <Modal title={tx('Tahsilat planını sil', 'Delete collection plan')} onClose={() => { if (!removing) setDeleting(null) }}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" disabled={removing} onClick={() => setDeleting(null)}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button variant="danger" disabled={removing} onClick={removePlan}>{tx('Planı sil', 'Delete plan')}</Button>
      </div>}>
      <p className="text-sm">{tx('Bu dönemin tahsilat planı silinsin mi?', 'Delete the collection plan for this period?')} · {monthLabel(deleting.period, lang)}</p>
      {deleteError && <Notice tone="red">{deleteError}</Notice>}
    </Modal>}
    {(adding || editing) && <DirectPlanForm companyId={companyId} plan={editing} onClose={closeEditor}
      onSaved={() => { closeEditor(); setPlanRevision(value => value + 1) }} />}
    {receiving && <CollectionPayment {...receiving} onClose={() => setReceiving(null)} onSaved={() => {
      setReceiving(null)
      onPayment(tx('Tahsilat dönem siparişlerine işlendi.', 'Payment applied to orders in this period.'))
    }} />}
  </>
}

type PlanPeriod = { period: string; entity_id: number; entity: string; total: number; remaining: number; tax: number }

function parsePlanAmount(value: string) {
  const trimmed = value.trim()
  return /^\d{1,3}(\.\d{3})+$/.test(trimmed) ? Number(trimmed.replaceAll('.', '')) : parseAmount(trimmed)
}

function formatPlanAmount(value: string) {
  const amount = parsePlanAmount(value)
  if (amount === null || !Number.isFinite(amount) || Number(amount.toFixed(2)) !== amount) return value
  return amount.toLocaleString('tr-TR', { maximumFractionDigits: 2 })
}

function DirectPlanForm({ companyId, plan, onClose, onSaved }: {
  companyId: number; plan: Plan | null; onClose: () => void; onSaved: () => void
}) {
  const { tx, lang } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [periods, setPeriods] = useState<PlanPeriod[]>([])
  const [selected, setSelected] = useState('')
  const [ads, setAds] = useState(num(plan ? collected(plan, 'ads', plan.ad_target) : 0))
  const [normal, setNormal] = useState(num(plan ? collected(plan, 'remainder', plan.normal_target ?? 0) : 0))
  const [descriptions, setDescriptions] = useState(() => ({
    ads: plan?.descriptions?.ads ?? collectionPartLabel('ads', 'withholding', tx),
    remainder: plan?.descriptions?.remainder ?? collectionPartLabel('remainder', 'invoiced', tx),
    cash: plan?.descriptions?.cash ?? collectionPartLabel('cash', 'cash', tx),
  }))
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const periodKey = (row: { period: string; entity_id: number }) => row.period + ':' + row.entity_id

  useEffect(() => {
    let live = true
    supabase.rpc('collection_plan_periods', { p_company: companyId }).then(({ data, error }) => {
      if (!live) return
      setLoading(false)
      if (error) return setError(error.message)
      const rows = data as PlanPeriod[]
      setPeriods(rows)
      const initial = plan ?? rows.find(row => Number(row.remaining) > 0) ?? rows[0]
      if (initial) setSelected(periodKey(initial))
    })
    return () => { live = false }
  }, [companyId, plan, supabase])

  const period = periods.find(row => periodKey(row) === selected)
  const total = Math.round(Number(period?.total ?? 0) * 100)
  const adValue = parsePlanAmount(ads)
  const normalValue = parsePlanAmount(normal)
  const adBase = adValue !== null && Number.isFinite(adValue) && adValue >= 0
    ? Math.round(adValue * 100 / 1.14) / 100
    : null
  const normalBase = normalValue !== null && Number.isFinite(normalValue) && normalValue >= 0
    ? Math.round(normalValue * 100 / 1.20) / 100
    : null
  // Orders without VAT: the customer who asks for an invoice pays the VAT, so only the base comes off the total.
  const vatOnTop = Boolean(period && Number(period.tax) === 0)
  const adPart = Number(vatOnTop ? adBase : adValue)
  const normalPart = Number(vatOnTop ? normalBase : normalValue)
  const cash = total - Math.round(adPart * 100) - Math.round(normalPart * 100)
  const valid = Boolean(period && adValue !== null && normalValue !== null &&
    Number.isFinite(adValue) && Number.isFinite(normalValue) && adValue >= 0 && normalValue >= 0 && cash >= 0)

  async function save() {
    if (!period || !valid || saving) return
    setSaving(true)
    setError('')
    const { error } = await supabase.rpc('save_direct_collection_plan', {
      p_company: companyId, p_entity: period.entity_id, p_period: period.period,
      p_ads: adPart, p_normal: normalPart, p_total: total / 100, p_descriptions: descriptions,
    })
    setSaving(false)
    if (error) {
      setError(error.message === 'Period total changed'
        ? tx('Dönem toplamı değişti. Planı yeniden açıp güncel tutarı kontrol edin.', 'The period total changed. Reopen the plan to review the new total.')
        : error.message)
      return
    }
    onSaved()
  }

  return <Modal title={plan ? tx('Tahsilat planını düzenle', 'Edit collection plan') : tx('Tahsilat Planı Ekle', 'Add Collection Plan')}
    onClose={() => { if (!saving) onClose() }}
    footer={<div className="ml-auto flex gap-2">
      <Button variant="ghost" disabled={saving} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
      <Button disabled={saving || !valid} onClick={save}>{tx('Planı kaydet', 'Save plan')}</Button>
    </div>}>
    <label className="grid gap-1 text-sm">{tx('Sipariş dönemi', 'Order period')}
      <select className={field} disabled={loading || saving || Boolean(plan)} value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">{loading ? tx('Yükleniyor…', 'Loading…') : tx('Dönem seçin', 'Choose a period')}</option>
        {periods.map(row => <option key={periodKey(row)} value={periodKey(row)}>{monthLabel(row.period, lang)} · {row.entity} · {money(row.total)}</option>)}
      </select>
    </label>
    {period && <>
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-brand-soft p-3 text-sm">
        <div>{tx('Sipariş toplamı', 'Order total')}<p className="text-xl font-bold tabular">{money(period.total)}</p></div>
        <div>{tx('Açık bakiye', 'Outstanding')}<p className="text-xl font-bold tabular">{money(period.remaining)}</p></div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1 text-sm"><span className="font-semibold">{tx('1. %14 tevkifatlı tahsilat tutarı', '1. Amount collected after withholding')}</span>
          <input className={field + ' tabular'} inputMode="decimal" value={ads} onChange={e => setAds(e.target.value)} onBlur={() => setAds(formatPlanAmount(ads))} />
        </label>
        <div className="grid gap-1 text-sm">
          <span className="font-semibold">{tx('Fatura matrahı (KDV hariç)', 'Invoice base (excl. VAT)')}</span>
          <output className={field + ' tabular'}>{adBase === null ? '—' : money(adBase)}</output>
        </div>
      </div>
      <label className="grid gap-1 text-xs text-gray-600">{tx('Tevkifatlı kalem açıklaması', 'Withholding line description')}
        <input className={field} value={descriptions.ads} onChange={e => setDescriptions({ ...descriptions, ads: e.target.value })} />
      </label>
      <div className="space-y-1">
        <div className="grid items-end gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-sm"><span className="font-semibold">{tx('2. Normal fatura tutarı', '2. Standard invoice amount')}</span>
            <span className="text-xs text-gray-600">{tx('KDV tutarı: %20 (KDV dahil)', 'VAT: 20% (VAT included)')}</span>
            <input className={field + ' tabular'} inputMode="decimal" value={normal} onChange={e => setNormal(e.target.value)} onBlur={() => setNormal(formatPlanAmount(normal))} />
          </label>
          <div className="grid gap-1 text-sm">
            <span className="font-semibold">{tx('Fatura matrahı (KDV hariç)', 'Invoice base (excl. VAT)')}</span>
            <output className={field + ' tabular'}>{normalBase === null ? '—' : money(normalBase)}</output>
          </div>
        </div>
        <button type="button" className="text-xs font-semibold text-brand hover:underline"
          onClick={() => setNormal(formatPlanAmount(num(cents(Math.max(0, total - Math.round(adPart * 100)) / 100 * (vatOnTop ? VAT.invoiced : 1)))))}>
          {tx('Kalanın tamamı %20 fatura', 'Invoice the entire remainder with 20% VAT')}
        </button>
      </div>
      <label className="grid gap-1 text-xs text-gray-600">{tx('Normal fatura açıklaması', 'Standard invoice description')}
        <input className={field} value={descriptions.remainder} onChange={e => setDescriptions({ ...descriptions, remainder: e.target.value })} />
      </label>
      <div className="rounded-xl bg-brand-soft p-3 text-sm">
        <p className="font-semibold">{tx('3. Elden tahsilat', '3. Cash collection')}</p>
        <p className="mt-1 text-lg font-bold tabular">{valid ? money(cash / 100) : '—'}</p>
        {vatOnTop && <p className="text-xs text-gray-600">{tx('Sipariş toplamı − fatura matrahları. Siparişler faturasız olduğu için KDV’yi müşteri öder.', 'Order total − invoice bases. The orders have no VAT, so the customer pays it on top.')}</p>}
        <label className="mt-1 grid gap-1 text-xs text-gray-600">{tx('Elden tahsilat açıklaması', 'Cash collection description')}
          <input className={field} value={descriptions.cash} onChange={e => setDescriptions({ ...descriptions, cash: e.target.value })} />
        </label>
      </div>
      {cash < 0 && <Notice tone="red">{tx('İlk iki kalemin toplamı dönem tutarını aşamaz.', 'The first two amounts cannot exceed the period total.')}</Notice>}
    </>}
    {!loading && !periods.length && !error && <Notice>{tx('Bu müşterinin TRY cinsinden sipariş dönemi yok.', 'This customer has no order periods in TRY.')}</Notice>}
    {error && <Notice tone="red">{error}</Notice>}
  </Modal>
}

export function CollectionPayment({ plan, part, limit, onClose, onSaved }: {
  plan: Plan; part: Part; limit: number; onClose: () => void; onSaved: () => void
}) {
  const { tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [accounts, setAccounts] = useState<{ id: number; name: string; kind: string }[]>([])
  const [account, setAccount] = useState('')
  const [requestId] = useState(() => crypto.randomUUID())
  const [amount, setAmount] = useState(num(limit))
  const [date, setDate] = useState(() => new Date().toLocaleDateString('sv-SE'))
  const [note, setNote] = useState(() => {
    const text = plan.descriptions?.[part] ?? collectionPartLabel(part, plan.remainder_method, tx)
    const gross = collected(plan, part, limit)
    return gross === limit ? text : `${text} + ${tx('KDV', 'VAT')} ${num(gross)}`
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  // Parts with VAT on top are entered without VAT, so they stay in TRY.
  const canForeign = collected(plan, part, limit) === limit
  const [foreign, setForeign] = useState(false)
  const [receivedCurrency, setReceivedCurrency] = useState('GBP')
  const [receivedAmount, setReceivedAmount] = useState('')
  const [typedRate, setTypedRate] = useState<string | null>(null)
  const [closeFull, setCloseFull] = useState(false)
  const dayRate = useDayRate(foreign, receivedCurrency, 'TRY', date)
  const rateText = typedRate ?? (dayRate ? rateInput(dayRate) : '')
  const received = parseAmount(receivedAmount)
  const rate = parseAmount(rateText)
  const credit = received && rate ? cents(received * rate) : null

  useEffect(() => {
    supabase.from('accounts').select('id,name,kind').eq('active', true).order('name').then(result => {
      if (result.error) setError(result.error.message)
      else setAccounts(result.data ?? [])
    })
  }, [supabase])

  async function saveForeign() {
    if (!account || !date || !received || received <= 0 || !rate || rate <= 0 || credit === null) {
      return setError(tx('Hesap, tarih, gelen tutar ve kuru girin.', 'Enter an account, date, the amount received and the rate.'))
    }
    if (!closeFull && credit > limit) {
      return setError(tx('Gelen para bu kalemden fazla. Farkı yok saymak için “tam kapat”ı işaretleyin ya da fazlayı avans bırakmak için Tahsilat Ekle’den girin.',
        'The money is more than this part. Tick “close fully” to ignore the difference, or use Add Payment to keep the rest as an advance.'))
    }
    setSaving(true)
    setError('')
    const result = await supabase.rpc('record_collection_plan_foreign_payment', {
      p_plan: plan.id, p_part: part, p_account: Number(account), p_date: date, p_received_currency: receivedCurrency,
      p_received_amount: received, p_rate: rate, p_close_full: closeFull, p_notes: note, p_request: requestId,
    })
    setSaving(false)
    if (result.error) return setError(result.error.message)
    onSaved()
  }

  async function save() {
    if (saving) return
    if (foreign) return saveForeign()
    const value = parseAmount(amount)
    if (!account || !date || value === null || !Number.isFinite(value) || value <= 0 || value > limit) {
      return setError(tx('Hesap, tarih ve geçerli bir tutar girin.', 'Enter an account, date and valid amount.'))
    }
    setSaving(true)
    setError('')
    const result = await supabase.rpc('record_collection_plan_payment', {
      p_plan: plan.id, p_part: part, p_account: Number(account), p_date: date, p_amount: value, p_notes: note, p_request: requestId,
    })
    setSaving(false)
    if (result.error) return setError(result.error.message)
    onSaved()
  }

  return <Modal title={tx('Plan kalemine tahsilat gir', 'Record planned collection')} onClose={() => { if (!saving) onClose() }}
    footer={<div className="ml-auto flex gap-2">
      <Button variant="ghost" disabled={saving} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
      <Button disabled={saving || !account} onClick={save}>{tx('Kaydet', 'Save')}</Button>
    </div>}>
    {canForeign && <PaymentModes tx={tx} foreign={foreign} onChange={on => { setForeign(on); setTypedRate(null); setError('') }} className="mb-3" />}
    {!canForeign && <Notice>{tx(
      `Müşteriden KDV dahil ${money(collected(plan, part, limit))} alınır. Buraya KDV hariç ${money(limit)} girilir, borçtan bu düşer.`,
      `The customer pays ${money(collected(plan, part, limit))} including VAT. Enter ${money(limit)} here, excluding VAT; this comes off the debt.`)}</Notice>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">{tx('Hesap', 'Account')}<select className={field} value={account} onChange={e => setAccount(e.target.value)}>
        <option value="">{tx('Seçin', 'Choose')}</option>
        {accounts.filter(a => a.kind === 'cash' || (part !== 'cash' && (part !== 'remainder' || plan.remainder_method !== 'cash')))
          .map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>
      <label className="grid gap-1 text-sm">{tx('Tarih', 'Date')}<DateInput className={field} value={date} onChange={e => setDate(e.target.value)} /></label>
      {!foreign && <label className="grid gap-1 text-sm">{tx('Tutar (TRY)', 'Amount (TRY)')}<input className={field} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>}
      <label className={`grid gap-1 text-sm ${foreign ? 'sm:col-span-2' : ''}`}>{tx('Not', 'Note')}<input className={field} value={note} onChange={e => setNote(e.target.value)} /></label>
    </div>
    {foreign && <div className="mt-3 grid gap-3 sm:grid-cols-3">
      <label className="grid gap-1 text-sm">{tx('Gelen para birimi', 'Received currency')}<select className={field} value={receivedCurrency}
        onChange={e => { setReceivedCurrency(e.target.value); setTypedRate(null) }}>{receivedOptions('TRY').map(c => <option key={c}>{c}</option>)}</select></label>
      <label className="grid gap-1 text-sm">{tx('Gelen tutar', 'Amount received')}<input className={`${field} w-full min-w-0 text-right tabular`} inputMode="decimal" placeholder="0,00"
        value={receivedAmount} onChange={e => setReceivedAmount(e.target.value)} /></label>
      <label className="grid gap-1 text-sm">{tx('Kur (TRY)', 'Rate (TRY)')}<input className={`${field} w-full min-w-0 text-right tabular`} inputMode="decimal" placeholder="0,0000"
        value={rateText} onChange={e => setTypedRate(e.target.value)} /></label>
      <EquivalentBox tx={tx} debtCurrency="TRY" receivedCurrency={receivedCurrency} received={received} credit={credit} target={limit}
        closeFull={closeFull} dayRate={dayRate} overText={tx('bu kaleme sığmaz', 'does not fit this part')} className="sm:col-span-3" />
      <label className="flex items-center gap-2 text-sm sm:col-span-3">
        <input type="checkbox" checked={closeFull} onChange={e => setCloseFull(e.target.checked)} />
        {tx(`Bu kalemi tam kapat (${money(limit)} düşülür, kur farkı yok sayılır)`, `Close this part fully (${money(limit)} is taken off; the currency difference is ignored)`)}
      </label>
    </div>}
    {error && <Notice tone="red">{error}</Notice>}
  </Modal>
}
