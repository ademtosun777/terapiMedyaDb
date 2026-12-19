'use client'

import { DateInput } from '@/components/DateInput'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ReceiptText, X, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useMe } from '@/lib/me'
import { useLang } from '@/lib/i18n'
import { invoiceLabel, money, num, parseAmount } from '@/lib/format'
import { Button, Modal, Notice, field } from '@/components/ui'

/** An existing order as the form needs it (from orders_search). */
export type OrderRow = {
  id: number; order_date: string; due_date: string | null; period: string | null
  company_id: number; company: string; service_id: number; project: string | null; notes: string | null
  entity_id: number; currency: string; quantity: number; unit_price: number; subtotal: number
  invoice_type: string; tax: number; total: number; cost: number; responsible_id: number | null
  paid: number; legacy_id?: number | null; from_billing?: boolean
}

type Opt = { id: number; name: string }
type Service = Opt & { kind: 'fixed' | 'ads' }
type Sub = { unit_price: number | null; invoice_type: string; responsible_id: number | null; currency: string; entity_id: number; cost: number }

/** Loads one order in the shape the form needs (for the customer card). */
export async function loadOrder(supabase: ReturnType<typeof createClient>, id: number): Promise<OrderRow | null> {
  const { data } = await supabase.from('orders')
    .select('id, order_date, due_date, period, company_id, service_id, project, notes, entity_id, currency, quantity, unit_price, subtotal, invoice_type, tax, total, cost, responsible_id, legacy_id, billing_run_id, companies(name)')
    .eq('id', id).single()
  if (!data) return null
  const { data: b } = await supabase.from('order_balances').select('paid').eq('order_id', id).single()
  const o = data as unknown as OrderRow & { billing_run_id: number | null; companies: { name: string } }
  return { ...o, company: o.companies.name, paid: Number(b?.paid ?? 0), from_billing: o.billing_run_id != null }
}

const RATE: Record<string, number> = { faturali: 20, tevkifatli: 14, ihracat: 0, faturasiz: 0 }
const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF']
const today = () => new Date().toLocaleDateString('sv-SE')

export function OrderForm({ order, companyId, deleteOnly = false, onClose, onSaved }: {
  order?: OrderRow | null
  companyId?: number
  deleteOnly?: boolean
  onClose: () => void
  onSaved: (text: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const { lang, tx, tn } = useLang()
  const editing = !!order

  const [companies, setCompanies] = useState<Opt[]>([])
  const [services, setServices] = useState<Service[]>([])
  const [members, setMembers] = useState<Opt[]>([])
  const [entities, setEntities] = useState<Opt[]>([])

  const [company, setCompany] = useState<number | null>(order?.company_id ?? companyId ?? null)
  const [service, setService] = useState<number | null>(order?.service_id ?? null)
  const [entity, setEntity] = useState<number>(order?.entity_id ?? 1)
  const [orderDate, setOrderDate] = useState(order?.order_date ?? today())
  const [dueDate, setDueDate] = useState(order?.due_date ?? '')
  const [period, setPeriod] = useState(order?.period ? order.period.slice(0, 7) : '')
  const [currency, setCurrency] = useState(order?.currency ?? 'TRY')
  const [quantity, setQuantity] = useState(order ? num(order.quantity) : '1')
  const [unitPrice, setUnitPrice] = useState(order ? num(order.unit_price) : '')
  const [invoiceType, setInvoiceType] = useState(order?.invoice_type ?? 'faturali')
  const [cost, setCost] = useState(order ? num(order.cost ?? 0) : '')
  const [responsible, setResponsible] = useState<number | null>(order?.responsible_id ?? null)
  const [project, setProject] = useState(order?.project ?? '')
  const [notes, setNotes] = useState(order?.notes ?? '')
  const [prefill, setPrefill] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('companies').select('id, name').order('name').then(({ data }) => setCompanies(data ?? []))
    supabase.from('services').select('id, name, kind').eq('active', true).order('name').then(({ data }) => setServices((data as Service[]) ?? []))
    supabase.from('team_members').select('id, name:full_name').eq('active', true).order('full_name').then(({ data }) => setMembers(data ?? []))
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
  }, [supabase])

  const serviceKind = services.find(s => s.id === service)?.kind
  // Ad management is always tevkifatlı when invoiced (the database enforces it too).
  const effectiveType = serviceKind === 'ads' && invoiceType === 'faturali' ? 'tevkifatli' : invoiceType

  /** New order: fill price, invoice type, responsible etc. from the customer's subscription for this service. */
  async function pickService(id: number | null) {
    setService(id)
    setPrefill('')
    if (editing || !id || !company) return
    const { data } = await supabase.from('subscriptions')
      .select('unit_price, invoice_type, responsible_id, currency, entity_id, cost')
      .eq('company_id', company).eq('service_id', id).eq('status', 'active').limit(1)
    const s = (data as Sub[] | null)?.[0]
    if (!s) return
    if (s.unit_price != null) setUnitPrice(num(s.unit_price))
    setInvoiceType(s.invoice_type)
    setResponsible(s.responsible_id)
    setCurrency(s.currency)
    setEntity(s.entity_id)
    if (Number(s.cost)) setCost(num(s.cost))
    setPrefill(tx('Fiyat ve fatura tipi müşterinin aboneliğinden geldi.', 'Price and invoice type come from the customer’s subscription.'))
  }

  const q = parseAmount(quantity) ?? 0
  const p = parseAmount(unitPrice) ?? 0
  const sub = Math.round(q * p * 100) / 100
  // An edited order keeps its own VAT rate (e.g. 18% history) unless the invoice type changes.
  const keptRate = editing && order && effectiveType === order.invoice_type && Number(order.subtotal)
    ? Math.round((Number(order.tax) / Number(order.subtotal)) * 10000) / 100 : null
  const rate = keptRate ?? RATE[effectiveType]
  const tax = Math.round(sub * rate) / 100
  const total = sub + tax

  async function save() {
    setError('')
    const qv = parseAmount(quantity), pv = parseAmount(unitPrice), cv = parseAmount(cost)
    if (!company) return setError(tx('Müşteri seçin.', 'Choose a customer.'))
    if (!service) return setError(tx('Hizmet seçin.', 'Choose a service.'))
    if (qv === null || Number.isNaN(qv) || qv <= 0) return setError(tx('Adet geçerli değil.', 'Quantity is not valid.'))
    if (pv === null || Number.isNaN(pv) || pv < 0) return setError(tx('Birim fiyat geçerli değil.', 'Unit price is not valid.'))
    if (cv !== null && (Number.isNaN(cv) || cv < 0)) return setError(tx('Maliyet geçerli değil.', 'Cost is not valid.'))
    if (dueDate && dueDate < orderDate) return setError(tx('Vade sipariş tarihinden önce olamaz.', 'Due date cannot be before the order date.'))

    const row: Record<string, unknown> = {
      company_id: company, service_id: service, entity_id: entity,
      order_date: orderDate, due_date: dueDate || null, period: period ? `${period}-01` : null,
      currency, quantity: qv, unit_price: pv, invoice_type: effectiveType, cost: cv ?? 0,
      responsible_id: responsible, project: project.trim() || null, notes: notes.trim() || null,
    }
    if (!editing) row.tax_rate = null // the database sets it from the invoice type
    else if (effectiveType !== order!.invoice_type) row.tax_rate = RATE[effectiveType]

    setSaving(true)
    const { error } = editing
      ? await supabase.from('orders').update(row).eq('id', order!.id)
      : await supabase.from('orders').insert(row)
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(editing ? tx('Sipariş güncellendi.', 'Order updated.') : tx('Sipariş eklendi.', 'Order added.'))
  }

  async function remove() {
    if (!order || me?.role !== 'admin' || saving) return
    setSaving(true)
    const { data, error } = await supabase.from('orders').delete().eq('id', order.id).select('id').maybeSingle()
    setSaving(false)
    if (error || !data) return setError(error?.message ?? tx('Sipariş silinemedi.', 'Could not delete the order.'))
    onSaved(tx('Sipariş silindi.', 'Order deleted.'))
  }

  if (deleteOnly && order) return (
    <Modal title={tx('Siparişi sil', 'Delete order')} onClose={() => { if (!saving) onClose() }}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button variant="danger" onClick={remove} disabled={saving || me?.role !== 'admin'}>{tx('Evet, sil', 'Yes, delete')}</Button>
      </div>}>
      <p className="text-sm">#{order.id} · {money(order.total, order.currency)}</p>
      <p className="text-sm text-gray-600">{Number(order.paid) > 0.05
        ? tx('Dağıtılan tahsilat avansa döner. Silme işlemi geri alınamaz.', 'Applied payments return to advance. This action cannot be undone.')
        : tx('Bu işlem geri alınamaz.', 'This action cannot be undone.')}</p>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )

  const label = 'text-xs font-semibold'
  const input = `${field} w-full mt-1`

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 overflow-y-auto" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-white rounded-2xl border border-line w-full max-w-3xl my-8 shadow-lg">
        <div className="flex items-center gap-2 px-4 py-3 rounded-t-2xl border-b border-line" style={{ background: 'color-mix(in srgb, #d9d3f1 var(--tm), transparent)' }}>
          <ReceiptText size={16} color="var(--brand)" />
          <p className="text-sm font-semibold flex-1">{editing ? <>{tx('Siparişi düzenle', 'Edit order')}{order?.legacy_id ? ` · #${order.legacy_id}` : ''}</> : tx('Sipariş ekle', 'Add order')}</p>
          <button onClick={onClose} aria-label={tx('Kapat', 'Close')} className="p-1 rounded-lg hover:bg-white/60"><X size={16} /></button>
        </div>

        <div className="p-4 space-y-4">
          {editing && Number(order!.paid) > 0.05 && (
            <Notice>{tx(`Bu siparişe ${money(order!.paid, order!.currency)} tahsilat dağıtılmış. Toplam bunun altına indirilemez.`,
              `${money(order!.paid, order!.currency)} of payments are applied to this order. The total cannot go below that.`)}</Notice>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <label className={label}>{tx('Müşteri', 'Customer')} *
              <CompanyPicker options={companies} value={company} onChange={setCompany} placeholder={tx('Müşteri ara', 'Search customer')} />
            </label>
            <label className={label}>{tx('Hizmet', 'Service')} *
              <select value={service ?? ''} onChange={e => pickService(e.target.value ? Number(e.target.value) : null)} className={input}>
                <option value="">{tx('Seçin', 'Choose')}</option>
                {services.map(s => <option key={s.id} value={s.id}>{tn(s.name)}</option>)}
              </select>
            </label>
          </div>
          {prefill && <p className="text-xs text-green-700 -mt-2">{prefill}</p>}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <label className={label}>{tx('Sipariş tarihi', 'Order date')} *
              <DateInput value={orderDate} onChange={e => setOrderDate(e.target.value)} className={input} />
            </label>
            <label className={label}>{tx('Vade', 'Due date')}
              <DateInput value={dueDate} min={orderDate} onChange={e => setDueDate(e.target.value)} className={input} />
            </label>
            <label className={label}>{tx('Dönem (aylık hizmet)', 'Period (monthly)')}
              <input type="month" value={period} onChange={e => setPeriod(e.target.value)} className={input} />
            </label>
            <label className={label}>{tx('Şirket', 'Company')}
              <select value={entity} onChange={e => setEntity(Number(e.target.value))} className={input}>
                {entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
          </div>
          {!dueDate && <p className="text-[11px] text-muted -mt-2">{tx('Vade boş bırakılırsa sipariş tarihinden 15 gün sonrası olur.', 'If left empty, the due date is 15 days after the order date.')}</p>}

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <label className={label}>{tx('Para birimi', 'Currency')}
              <select value={currency} onChange={e => setCurrency(e.target.value)} className={input} disabled={editing && Number(order!.paid) > 0.05}>
                {CURRENCIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className={label}>{tx('Adet', 'Quantity')}
              <input inputMode="decimal" value={quantity} onChange={e => setQuantity(e.target.value)} className={`${input} text-right tabular`} />
            </label>
            <label className={label}>{tx('Birim fiyat', 'Unit price')} *
              <input inputMode="decimal" value={unitPrice} onChange={e => setUnitPrice(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
            </label>
            <label className={`${label} col-span-2 sm:col-span-1`}>{tx('Fatura tipi', 'Invoice type')}
              <select value={effectiveType} onChange={e => setInvoiceType(e.target.value)} className={input}>
                {['faturali', 'tevkifatli', 'ihracat', 'faturasiz'].filter(t => !(serviceKind === 'ads' && t === 'faturali'))
                  .map(t => <option key={t} value={t}>{invoiceLabel(t, lang)}</option>)}
              </select>
            </label>
            <label className={label}>{tx('Maliyet', 'Cost')}
              <input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
            </label>
          </div>
          {serviceKind === 'ads' && <p className="text-[11px] text-muted -mt-2">{tx('Reklam yönetimi faturalıysa her zaman tevkifatlı kesilir.', 'Ad management is always invoiced with withholding when invoiced.')}</p>}

          <div className="grid sm:grid-cols-3 gap-3">
            <label className={label}>{tx('Sorumlu', 'Responsible')}
              <select value={responsible ?? ''} onChange={e => setResponsible(e.target.value ? Number(e.target.value) : null)} className={input}>
                <option value="">—</option>
                {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label className={label}>{tx('Proje / marka', 'Project / brand')}
              <input value={project} onChange={e => setProject(e.target.value)} className={input} />
            </label>
            <label className={label}>{tx('Not', 'Note')}
              <input value={notes} onChange={e => setNotes(e.target.value)} className={input} />
            </label>
          </div>

          <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 text-sm rounded-xl px-4 py-3 bg-bg">
            <span>{tx('Ara toplam', 'Subtotal')}: <b className="tabular">{money(sub, currency)}</b></span>
            <span>{tx('KDV', 'VAT')} %{num(rate).replace(/,00$/, '')}: <b className="tabular">{money(tax, currency)}</b></span>
            <span>{tx('Toplam', 'Total')}: <b className="tabular text-brand">{money(total, currency)}</b></span>
          </div>

          {error && <Notice tone="red">{error}</Notice>}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-line">
          {editing && me?.role === 'admin' && (confirmDelete ? (
            <>
              <span className="text-sm text-red-500">
                {Number(order!.paid) > 0.05
                  ? tx('Silinsin mi? Dağıtılan tahsilat avansa döner.', 'Delete? Applied payments go back to advance.')
                  : tx('Silinsin mi? Geri alınamaz.', 'Delete? This cannot be undone.')}
              </span>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={saving}>{tx('Hayır', 'No')}</Button>
              <Button variant="danger" onClick={remove} disabled={saving}>{tx('Evet, sil', 'Yes, delete')}</Button>
            </>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-sm text-red-500 hover:underline">
              <Trash2 size={14} /> {tx('Sil', 'Delete')}
            </button>
          ))}
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
            <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Type to find a customer among ~400. */
export function CompanyPicker({ options, value, onChange, placeholder }: {
  options: Opt[]; value: number | null; onChange: (id: number | null) => void; placeholder: string
}) {
  const selected = options.find(o => o.id === value)
  const [text, setText] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const shown = text ?? selected?.name ?? ''
  const needle = (text ?? '').toLocaleLowerCase('tr')
  const matches = options.filter(o => !needle || o.name.toLocaleLowerCase('tr').includes(needle)).slice(0, 50)

  return (
    <div ref={box} className="relative" onBlur={e => { if (!box.current?.contains(e.relatedTarget as Node)) { setOpen(false); setText(null) } }}>
      <input value={shown} placeholder={placeholder} onFocus={() => setOpen(true)}
        onChange={e => { setText(e.target.value); setOpen(true) }} className={`${field} w-full mt-1`} />
      {open && (
        <div className="absolute z-10 left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-white rounded-xl border border-line shadow-lg py-1">
          {matches.length === 0 && <p className="px-3 py-2 text-xs text-muted">—</p>}
          {matches.map(o => (
            <button key={o.id} type="button" onMouseDown={e => e.preventDefault()}
              onClick={() => { onChange(o.id); setText(null); setOpen(false) }}
              className={`block w-full text-left px-3 py-1.5 text-sm hover:bg-brand-soft ${o.id === value ? 'font-semibold text-brand' : ''}`}>
              {o.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
