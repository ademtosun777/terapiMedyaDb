'use client'

import { DateInput } from '@/components/DateInput'

import { PagedRows } from '@/components/Pager'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRightCircle, CalendarClock, Pencil, Plus, XCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { fmtDate, useLang } from '@/lib/i18n'
import { TINT, invoiceLabel, money, num, parseAmount } from '@/lib/format'
import { Badge, Button, Card, Empty, Modal, Notice, Stat, THead, field, th } from '@/components/ui'
import { CompanyPicker } from '@/components/OrderForm'

// Planlanan siparişler: expected work with an estimate. Not debt and not revenue until it is
// converted into a real order; the dashboard can use it for forecasts.

type Plan = {
  id: number; company_id: number; service_id: number; entity_id: number; planned_date: string; currency: string
  amount: number; est_cost: number; invoice_type: 'faturali' | 'tevkifatli' | 'ihracat' | 'faturasiz'; description: string | null
  status: 'planned' | 'converted' | 'cancelled'; order_id: number | null; responsible_id: number | null
  companies: { name: string }; services: { name: string }
}
type Opt = { id: number; name: string }
const today = () => new Date().toLocaleDateString('sv-SE')

export function PlannedOrders({ canEdit, onConverted }: { canEdit: boolean; onConverted: (text: string) => void }) {
  const { sort: planSort, toggle: planToggle } = useSort<'date' | 'customer' | 'invoice' | 'amount' | 'cost' | 'profit' | 'status'>({ key: 'date', dir: 'asc' })
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx } = useLang()
  const [rows, setRows] = useState<Plan[] | null>(null)
  const [show, setShow] = useState<'planned' | 'all'>('planned')
  const [editing, setEditing] = useState<Plan | 'new' | null>(null)
  const [converting, setConverting] = useState<Plan | null>(null)
  const [convertDate, setConvertDate] = useState(today())
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    let qry = supabase.from('planned_orders').select('*, companies(name), services(name)').order('planned_date')
    if (show === 'planned') qry = qry.eq('status', 'planned')
    qry.then(({ data, error }) => { if (!live) return; if (error) setMessage({ tone: 'red', text: error.message }); setRows((data as Plan[]) ?? []) })
    return () => { live = false }
  }, [supabase, show, reload])

  const open = (rows ?? []).filter(r => r.status === 'planned')
  const byCur = open.reduce<Record<string, { amount: number; cost: number }>>((t, r) => {
    const x = t[r.currency] ?? { amount: 0, cost: 0 }; x.amount += Number(r.amount); x.cost += Number(r.est_cost); t[r.currency] = x; return t
  }, {})

  async function convert() {
    if (!converting) return
    const { data, error } = await supabase.rpc('convert_planned_order', { p_id: converting.id, p_order_date: convertDate })
    if (error) { setConverting(null); return setMessage({ tone: 'red', text: error.message }) }
    setConverting(null); setReload(r => r + 1)
    onConverted(tx(`${converting.companies.name}: plan siparişe çevrildi (#${data}).`, `${converting.companies.name}: plan turned into order #${data}.`))
  }

  async function cancel(p: Plan) {
    if (!confirm(tx('Bu plan iptal edilsin mi?', 'Cancel this plan?'))) return
    const { error } = await supabase.from('planned_orders').update({ status: 'cancelled' }).eq('id', p.id)
    if (error) return setMessage({ tone: 'red', text: error.message })
    setReload(r => r + 1)
  }

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        <Stat label={tx('Bekleyen plan', 'Open plans')} value={open.length} tint={TINT.orders} />
        {Object.entries(byCur).slice(0, 3).map(([c, v]) => (
          <Stat key={c} label={tx(`Tahmini gelir (${c})`, `Expected revenue (${c})`)} value={money(v.amount, c)}
            hint={tx(`tahmini kâr ${money(v.amount - v.cost, c)}`, `expected profit ${money(v.amount - v.cost, c)}`)} tone="green" />
        ))}
      </div>
      {message && <div className="mb-3"><Notice tone={message.tone}>{message.text}</Notice></div>}
      <Card className="overflow-x-auto" tint={TINT.orders} icon={<CalendarClock size={16} color="var(--brand)" />}
        title={tx('Planlanan siparişler', 'Planned orders')}
        action={<div className="flex items-center gap-3">
          <select value={show} onChange={e => { setRows(null); setShow(e.target.value as 'planned' | 'all') }} className={`${field} py-1 text-xs`}>
            <option value="planned">{tx('Bekleyenler', 'Open')}</option><option value="all">{tx('Tümü (çevrilen, iptal)', 'All (converted, cancelled)')}</option>
          </select>
          {canEdit && <button onClick={() => { setMessage(null); setEditing('new') }} className="flex items-center gap-1 text-xs text-brand hover:underline"><Plus size={13} /> {tx('Plan ekle', 'Add plan')}</button>}
        </div>}>
        <p className="px-4 pt-3 text-xs text-muted">{tx('Planlar borca ve gelire girmez; siparişe çevrilince gerçek sipariş olur.', 'Plans are not debt or revenue; converted, they become real orders.')}</p>
        {rows === null ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : rows.length === 0 ? <Empty>{tx('Plan yok.', 'No plans.')}</Empty> : (
          <table className="w-full text-sm min-w-[900px] mt-2">
            <THead tint="color-mix(in srgb, #faf7f2 var(--tm), transparent)">
              <SortTh k="date" sort={planSort} onSort={planToggle} firstDir="asc">{tx('Planlanan tarih', 'Planned date')}</SortTh><SortTh k="customer" sort={planSort} onSort={planToggle} firstDir="asc">{tx('Müşteri / hizmet', 'Customer / service')}</SortTh>
              <SortTh k="invoice" sort={planSort} onSort={planToggle} firstDir="asc">{tx('Fatura', 'Invoice')}</SortTh>
              <SortTh k="amount" sort={planSort} onSort={planToggle} align="right">{tx('Tahmini tutar', 'Estimate')}</SortTh><SortTh k="cost" sort={planSort} onSort={planToggle} align="right">{tx('Tahmini maliyet', 'Est. cost')}</SortTh>
              <SortTh k="profit" sort={planSort} onSort={planToggle} align="right">{tx('Beklenen kâr', 'Expected profit')}</SortTh><SortTh k="status" sort={planSort} onSort={planToggle} firstDir="asc">{tx('Durum', 'Status')}</SortTh><th className={th} />
            </THead>
            <PagedRows columns={8} rows={sortRows(rows, planSort, (p, key) => ({
                date: p.planned_date,
                customer: p.companies.name + " ? " + p.services.name,
                invoice: invoiceLabel(p.invoice_type, lang),
                amount: Number(p.amount),
                cost: Number(p.est_cost),
                profit: Number(p.amount) - Number(p.est_cost),
                status: p.status,
              })[key])} render={p => (
                <tr key={p.id} className={`border-t border-hairline ${p.status === 'planned' ? '' : 'opacity-60'}`}>
                  <td className="px-3 py-2 whitespace-nowrap" style={{ color: p.status === 'planned' && p.planned_date < today() ? 'var(--c-red)' : undefined }}>{fmtDate(p.planned_date, lang)}</td>
                  <td className="px-3 py-2"><Link href={`/musteriler/${p.company_id}`} className="font-semibold hover:text-brand">{p.companies.name}</Link>
                    <p className="text-xs text-muted">{p.services.name}{p.description ? ` · ${p.description}` : ''}</p></td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{invoiceLabel(p.invoice_type, lang)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{money(p.amount, p.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap text-muted">{money(p.est_cost, p.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold text-green-700">{money(Number(p.amount) - Number(p.est_cost), p.currency)}</td>
                  <td className="px-3 py-2">{p.status === 'planned' ? <Badge tone="amber">{tx('Planlandı', 'Planned')}</Badge>
                    : p.status === 'converted' ? <Badge tone="green">{tx('Siparişe çevrildi', 'Converted')}</Badge> : <Badge>{tx('İptal', 'Cancelled')}</Badge>}</td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    {canEdit && p.status === 'planned' && <>
                      <button onClick={() => { setConvertDate(p.planned_date < today() ? today() : p.planned_date); setConverting(p) }} title={tx('Siparişe çevir', 'Convert to order')}
                        className="p-1.5 rounded-lg text-muted hover:text-green-700 hover:bg-green-50"><ArrowRightCircle size={15} /></button>
                      <button onClick={() => { setMessage(null); setEditing(p) }} title={tx('Düzenle', 'Edit')} className="p-1.5 rounded-lg text-muted hover:text-brand hover:bg-brand-soft"><Pencil size={15} /></button>
                      <button onClick={() => cancel(p)} title={tx('İptal et', 'Cancel')} className="p-1.5 rounded-lg text-muted hover:text-red-500 hover:bg-red-50"><XCircle size={15} /></button>
                    </>}
                  </td>
                </tr>
              )} />
          </table>
        )}
      </Card>

      {editing && <PlanForm plan={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSaved={text => { setEditing(null); setMessage({ tone: 'green', text }); setReload(r => r + 1) }} />}
      {converting && (
        <Modal title={tx('Siparişe çevir', 'Convert to order')} icon={<ArrowRightCircle size={16} color="color-mix(in srgb, #16A34A var(--im), #fff)" />} tint={TINT.orders} onClose={() => setConverting(null)}
          footer={<div className="ml-auto flex gap-2"><Button variant="ghost" onClick={() => setConverting(null)}>{tx('Vazgeç', 'Cancel')}</Button><Button onClick={convert}>{tx('Sipariş oluştur', 'Create order')}</Button></div>}>
          <p className="text-sm">{tx(`${converting.companies.name} · ${converting.services.name} · ${money(converting.amount, converting.currency)} (KDV hariç) gerçek sipariş olacak ve borca yazılacak.`,
            `${converting.companies.name} · ${converting.services.name} · ${money(converting.amount, converting.currency)} (excl. VAT) becomes a real order and is added to the balance.`)}</p>
          <label className="text-xs font-semibold block">{tx('Sipariş tarihi', 'Order date')}
            <DateInput value={convertDate} onChange={e => setConvertDate(e.target.value)} className={`${field} w-full mt-1`} /></label>
          <p className="text-[11px] text-muted">{tx('Vade sipariş tarihinden 15 gün sonra olur; siparişten değiştirilebilir.', 'Due date: 15 days after the order date; editable on the order.')}</p>
        </Modal>
      )}
    </>
  )
}

function PlanForm({ plan, onClose, onSaved }: { plan: Plan | null; onClose: () => void; onSaved: (t: string) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const { tx, tn } = useLang()
  const [companies, setCompanies] = useState<Opt[]>([])
  const [services, setServices] = useState<Opt[]>([])
  const [members, setMembers] = useState<Opt[]>([])
  const [entities, setEntities] = useState<Opt[]>([])
  const [company, setCompany] = useState<number | null>(plan?.company_id ?? null)
  const [service, setService] = useState(plan?.service_id ? String(plan.service_id) : '')
  const [entity, setEntity] = useState(plan?.entity_id ?? 1)
  const [date, setDate] = useState(plan?.planned_date ?? today())
  const [currency, setCurrency] = useState(plan?.currency ?? 'TRY')
  const [amount, setAmount] = useState(plan ? num(plan.amount) : '')
  const [cost, setCost] = useState(plan ? num(plan.est_cost) : '')
  const [invoice, setInvoice] = useState<Plan['invoice_type']>(plan?.invoice_type ?? 'faturasiz')
  const [responsible, setResponsible] = useState(plan?.responsible_id ? String(plan.responsible_id) : '')
  const [description, setDescription] = useState(plan?.description ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('companies').select('id, name').order('name').then(({ data }) => setCompanies(data ?? []))
    supabase.from('services').select('id, name').eq('active', true).order('name').then(({ data }) => setServices(data ?? []))
    supabase.from('team_members').select('id, name:full_name').eq('active', true).order('full_name').then(({ data }) => setMembers(data ?? []))
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
  }, [supabase])

  async function save() {
    const a = parseAmount(amount), c = cost.trim() ? parseAmount(cost) : 0
    if (!company) return setError(tx('Müşteri seçin.', 'Choose a customer.'))
    if (!service) return setError(tx('Hizmet seçin.', 'Choose a service.'))
    if (a === null || Number.isNaN(a) || a < 0) return setError(tx('Tahmini tutarı yazın.', 'Enter the estimate.'))
    if (c === null || Number.isNaN(c) || c < 0) return setError(tx('Maliyet geçersiz.', 'Invalid cost.'))
    setSaving(true); setError('')
    const row = { company_id: company, service_id: Number(service), entity_id: entity, planned_date: date, currency, amount: a, est_cost: c,
      invoice_type: invoice, responsible_id: responsible ? Number(responsible) : null, description: description.trim() || null }
    const { error } = plan ? await supabase.from('planned_orders').update(row).eq('id', plan.id) : await supabase.from('planned_orders').insert(row)
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(plan ? tx('Plan güncellendi.', 'Plan updated.') : tx('Plan eklendi.', 'Plan added.'))
  }

  const label = 'text-xs font-semibold block'
  const input = `${field} w-full mt-1`
  return (
    <Modal title={plan ? tx('Planı düzenle', 'Edit plan') : tx('Plan ekle', 'Add plan')} icon={<CalendarClock size={16} color="var(--brand)" />} tint={TINT.orders} onClose={onClose} wide
      footer={<div className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? '…' : tx('Kaydet', 'Save')}</Button></div>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className={label}>{tx('Müşteri', 'Customer')} *<div className="mt-1"><CompanyPicker options={companies} value={company} onChange={setCompany} placeholder={tx('Müşteri ara', 'Search customer')} /></div></div>
        <label className={label}>{tx('Hizmet', 'Service')} *<select value={service} onChange={e => setService(e.target.value)} className={input}>
          <option value="">—</option>{services.map(s => <option key={s.id} value={s.id}>{tn(s.name)}</option>)}</select></label>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <label className={label}>{tx('Planlanan tarih', 'Planned date')} *<DateInput value={date} onChange={e => setDate(e.target.value)} className={input} /></label>
        <label className={label}>{tx('Para birimi', 'Currency')}<select value={currency} onChange={e => setCurrency(e.target.value)} className={input}>
          {['TRY', 'USD', 'EUR', 'GBP', 'AED'].map(c => <option key={c}>{c}</option>)}</select></label>
        <label className={label}>{tx('Tahmini tutar (KDV hariç)', 'Estimate (excl. VAT)')} *<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} /></label>
        <label className={label}>{tx('Tahmini maliyet', 'Est. cost')}<input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} /></label>
        <label className={label}>{tx('Fatura', 'Invoice')}<select value={invoice} onChange={e => setInvoice(e.target.value as Plan['invoice_type'])} className={input}>
          <option value="faturasiz">{tx('Faturasız', 'Not invoiced')}</option><option value="faturali">{tx('Faturalı %20', 'Invoiced 20%')}</option><option value="tevkifatli">{tx('Tevkifatlı %14', 'Withholding 14%')}</option><option value="ihracat">{tx('Faturalı %0 · Yurt dışı', 'Invoiced 0% · Abroad')}</option></select></label>
        <label className={label}>{tx('Şirket', 'Company')}<select value={entity} onChange={e => setEntity(Number(e.target.value))} className={input}>
          {entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
        <label className={`${label} col-span-2`}>{tx('Sorumlu', 'Responsible')}<select value={responsible} onChange={e => setResponsible(e.target.value)} className={input}>
          <option value="">—</option>{members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      </div>
      <label className={label}>{tx('Açıklama', 'Description')}<input value={description} onChange={e => setDescription(e.target.value)} className={input} /></label>
      {parseAmount(amount) ? <p className="text-xs text-muted">{tx('Beklenen kâr', 'Expected profit')}: <b className="text-green-700">{money((parseAmount(amount) ?? 0) - (parseAmount(cost) ?? 0), currency)}</b></p> : null}
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}
