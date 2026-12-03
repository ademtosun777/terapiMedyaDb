'use client'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Phone, Mail, Wallet, ReceiptText, Repeat, Plus, Pencil, Trash2, UserRound, MapPin, Globe, Tag, MessageCircle, FileText, CalendarDays, Share2 } from 'lucide-react'
import { OrderForm, loadOrder, type OrderRow } from '@/components/OrderForm'
import { CustomerForm, ContactForm, type CompanyRow, type ContactRow } from '@/components/CustomerForms'
import { CompanyAccounts } from '@/components/CompanyAccounts'
import { PaymentEdit } from '@/components/PaymentEdit'
import { SubscriptionForm, type SubscriptionRow } from '@/components/SubscriptionForm'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { TINT, invoiceLabel, money, num, parseAmount } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { Badge, Button, Card, Empty, Modal, Notice, THead, field, th } from '@/components/ui'

type Statement = {
  company: (CompanyRow & { sector: string | null; source: string | null; city: string | null; country: string | null; first_order: string | null }) | null
  contacts: ContactRow[]
  balances: { currency: string; billed: number; paid: number; remaining: number | null; overdue: number | null; advance: number }[]
  subscriptions: (SubscriptionRow & { responsible: string | null })[]
  orders: {
    id: number; legacy_id: number | null; order_date: string; due_date: string; period: string | null; service: string
    project: string | null; currency: string; subtotal: number; tax: number; total: number; invoice_type: string
    paid: number; remaining: number; notes: string | null; responsible: string | null
  }[]
  payments: {
    id: number; payment_date: string; currency: string; amount: number; notes: string | null
    is_legacy: boolean; account: string | null; allocated: number
  }[]
}

type Tx = (tr: string, en: string) => string
const today = () => new Date().toLocaleDateString('sv-SE')

function payStatus(o: Statement['orders'][number], tx: Tx) {
  if (Number(o.remaining) <= 0.05) return <Badge tone="green">{tx('Ödendi', 'Paid')}</Badge>
  if (Number(o.paid) > 0.05) return <Badge tone="amber">{tx('Kısmi', 'Partly paid')}</Badge>
  return o.due_date < today() ? <Badge tone="red">{tx('Gecikmiş', 'Overdue')}</Badge> : <Badge tone="gray">{tx('Ödenmedi', 'Unpaid')}</Badge>
}

export default function CustomerCard() {
  const { sort: paymentSort, toggle: paymentToggle } = useSort<'date' | 'account' | 'amount' | 'allocated' | 'note'>({ key: 'date', dir: 'desc' })
  const { sort: orderSort, toggle: orderToggle } = useSort<'date' | 'due' | 'service' | 'invoice' | 'total' | 'paid' | 'remaining' | 'status'>({ key: 'date', dir: 'desc' })
  const { id } = useParams<{ id: string }>()
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const { lang, tx } = useLang()
  const d = (s: string | null) => fmtDate(s, lang)
  const supabase = useMemo(() => createClient(), [])
  const [data, setData] = useState<Statement | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [onlyOpen, setOnlyOpen] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [showSelectedPayment, setShowSelectedPayment] = useState(false)
  const [orderForm, setOrderForm] = useState<OrderRow | 'new' | null>(null)
  const [orderDelete, setOrderDelete] = useState<OrderRow | null>(null)
  const [editCompany, setEditCompany] = useState(false)
  const [contactForm, setContactForm] = useState<ContactRow | 'new' | null>(null)
  const [subForm, setSubForm] = useState<SubscriptionRow | 'new' | null>(null)
  const [showEnded, setShowEnded] = useState(false)
  const [payEdit, setPayEdit] = useState<number | null>(null)
  const [payDelete, setPayDelete] = useState<number | null>(null)
  const [message, setMessage] = useState<{ tone: 'green' | 'red' | 'amber'; text: string } | null>(null)

  useEffect(() => {
    let live = true
    supabase.rpc('company_statement', { p_company: Number(id) }).then(({ data, error }) => {
      if (!live) return
      if (error) setError(error.message)
      else setData(data as Statement)
    })
    return () => { live = false }
  }, [id, reload, supabase])

  async function spreadAdvance() {
    setMessage(null)
    const { error } = await supabase.rpc('allocate_company_advances', { p_company_id: Number(id) })
    if (error) setMessage({ tone: 'red', text: error.message })
    else { setMessage({ tone: 'green', text: tx('Avans açık siparişlere dağıtıldı.', 'The advance was applied to open orders.') }); setReload(r => r + 1) }
  }

  if (error) return <Notice tone="red">{error}</Notice>
  if (!data) return <p className="text-sm text-muted">{tx('Yükleniyor…', 'Loading…')}</p>
  if (!data.company) return <Notice tone="red">{tx('Müşteri bulunamadı.', 'Customer not found.')}</Notice>

  const c = data.company
  const orders = onlyOpen ? data.orders.filter(o => Number(o.remaining) > 0.05) : data.orders
  const selected = data.orders.filter(o => selectedIds.includes(o.id) && Number(o.remaining) > 0.05)
  const selectedCurrency = selected[0]?.currency
  const selectedAmount = selected.reduce((sum, o) => sum + Math.round(Number(o.remaining) * 100), 0) / 100
  const hasAdvance = data.balances.some(b => Number(b.advance) > 0.05)
  const main = data.contacts.find(k => k.is_primary) ?? data.contacts[0]
  // WhatsApp: the first number only; 0xxx → 90xxx.
  const waPhone = (() => {
    const n = main?.phone?.split(/[-/,;]/)[0].replace(/[^\d]/g, '')
    return !n ? '' : n.startsWith('0') ? `9${n}` : n
  })()
  const ended = data.subscriptions.filter(s => s.status === 'ended')
  const subs = showEnded ? data.subscriptions : data.subscriptions.filter(s => s.status !== 'ended')
  const open = data.balances.filter(b => Number(b.remaining ?? 0) > 0.05)
  const overdue = data.balances.filter(b => Number(b.overdue ?? 0) > 0.05)
  const overdueCount = data.orders.filter(o => Number(o.remaining) > 0.05 && o.due_date < today()).length
  const saved = (text: string) => { setEditCompany(false); setContactForm(null); setSubForm(null); setMessage({ tone: 'green', text }); setReload(r => r + 1) }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl overflow-hidden bg-white border border-line">
        <div className="px-4 py-4 flex flex-wrap items-start gap-3" style={{ background: `linear-gradient(135deg, ${TINT.customers} 0%, #fdf1ec 100%)` }}>
          <Link href="/musteriler" className="p-1 rounded-lg hover:bg-white/70 mt-1" title={tx('Müşteriler', 'Customers')}><ArrowLeft size={18} /></Link>
          <div className="w-12 h-12 rounded-xl flex items-center justify-center text-base font-bold text-white flex-shrink-0"
            style={{ background: c.active ? '#E8673A' : '#9CA3AF' }}>
            {c.name.replace(/^(Op\.?|Prof\.?|Doç\.?|Dr\.?|Dt\.?)\s*/gi, '').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()}
          </div>
          <div className="flex-1 min-w-[240px]">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold">{c.name}</h1>
              {!c.active && <Badge>{tx('pasif', 'inactive')}</Badge>}
              {c.e_invoice && <Badge tone="blue">e-Fatura</Badge>}
              {c.e_archive && <Badge tone="blue">e-Arşiv</Badge>}
            </div>
            {c.legal_name && <p className="text-xs text-muted mt-0.5">{c.legal_name}</p>}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs mt-2">
              {main?.full_name && <span className="inline-flex items-center gap-1 font-semibold"><UserRound size={12} color="#E8673A" /> {main.full_name}</span>}
              {main?.phone && <a href={`tel:${main.phone}`} className="inline-flex items-center gap-1 hover:underline"><Phone size={12} color="#E8673A" /> {main.phone}</a>}
              {waPhone && <a href={`https://wa.me/${waPhone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline"><MessageCircle size={12} color="#16A34A" /> WhatsApp</a>}
              {main?.email && <a href={`mailto:${main.email}`} className="inline-flex items-center gap-1 hover:underline"><Mail size={12} color="#E8673A" /> {main.email}</a>}
            </div>
            {(c.city || c.country || c.website || c.sector) && <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {(c.city || c.country) && <span className="inline-flex items-center gap-1"><MapPin size={12} color="#E8673A" /> {[c.city, c.country].filter(Boolean).join(', ')}</span>}
              {c.website && <a href={c.website.startsWith('http') ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline"><Globe size={12} color="#E8673A" /> {c.website.replace(/^https?:\/\//, '')}</a>}
              {c.sector && <span className="inline-flex items-center gap-1 text-muted"><Tag size={12} /> {c.sector}</span>}
            </div>}
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="inline-flex items-center gap-1 text-gray-600"><CalendarDays size={12} className="text-brand" aria-hidden="true" /> {tx('İlk sipariş', 'First order')}: <span className="font-semibold tabular">{c.first_order ? d(c.first_order) : '—'}</span></span>
              {c.source && <span className="inline-flex items-center gap-1 text-gray-600"><Share2 size={12} className="text-brand" aria-hidden="true" /> {tx('Kaynak', 'Source')}: <span className="font-semibold">{c.source}</span></span>}
              {data.balances.filter(b => Number(b.advance) > 0.05).map(b => (
                <span key={b.currency} className="font-semibold text-green-700">{tx('Avans', 'Advance')} {money(b.advance, b.currency)}</span>
              ))}
            </div>
          </div>
          <div className="ml-auto flex max-w-full flex-col items-end gap-2">
            <div className="flex flex-wrap justify-end gap-2">
              <Link href={`/rapor/borc/${c.id}`} target="_blank" className="px-3 py-1.5 rounded-xl text-sm font-medium bg-white border border-line hover:bg-bg inline-flex items-center gap-1.5"><FileText size={14} /> {tx('Müşteri Kartı', 'Customer Card')}</Link>
              {finance && <button onClick={() => { setEditCompany(true); setMessage(null) }} className="px-3 py-1.5 rounded-xl text-sm font-medium bg-white border border-line hover:bg-bg inline-flex items-center gap-1.5"><Pencil size={13} /> {tx('Düzenle', 'Edit')}</button>}
              {finance && <button onClick={() => { setOrderForm('new'); setMessage(null) }} className="px-3 py-1.5 rounded-xl text-sm font-medium bg-white border border-line hover:bg-bg inline-flex items-center gap-1.5"><Plus size={14} /> {tx('Sipariş', 'Order')}</button>}
              {finance && <button onClick={() => { setShowForm(v => !v); setMessage(null) }} className="px-3 py-1.5 rounded-xl text-sm font-semibold text-white bg-brand hover:opacity-90 inline-flex items-center gap-1.5"><Plus size={14} /> {tx('Tahsilat', 'Payment')}</button>}
            </div>
            <div className={`w-fit max-w-full rounded-xl px-3 py-2 text-right ${open.length ? 'bg-[#FFF4E5] text-[#C2410C]' : 'bg-green-50 text-green-800'}`}>
              <p className="text-xs font-semibold">{tx('Toplam borç', 'Total due')}</p>
              <p className="text-2xl sm:text-3xl font-bold leading-tight tabular">
                {open.length ? open.map(b => money(b.remaining, b.currency)).join(' · ') : data.orders.length ? tx('Borcu yok', 'Nothing due') : '—'}
              </p>
              {overdue.length > 0 && (
                <p className="mt-1 text-[11px] text-gray-600">
                  {tx('Geciken', 'Overdue')}: {overdue.map(b => money(b.overdue, b.currency)).join(' · ')} ({tx(`${overdueCount} sipariş`, `${overdueCount} ${overdueCount === 1 ? 'order' : 'orders'}`)})
                </p>
              )}
            </div>
          </div>
        </div>

        <div className={`grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line px-4 py-2 ${c.notes ? 'xl:grid-cols-[auto_auto_fit-content(18rem)_minmax(0,1fr)_auto_auto]' : 'sm:grid-cols-3 xl:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto]'}`}>
          {[
            [tx('Vergi no', 'Tax number'), c.tax_number],
            [tx('Vergi dairesi', 'Tax office'), c.tax_office],
            [tx('Adres', 'Address'), c.address],
            ...(c.notes ? [[tx('Notlar', 'Notes'), c.notes]] : []),
            [tx('Sipariş', 'Orders'), data.orders.length],
            [tx('Tahsilat', 'Payments'), data.payments.length],
          ].map(([label, value]) => (
            <div key={label} className={`min-w-0 border-line even:border-l even:pl-4 xl:not-first:border-l xl:not-first:pl-4 ${c.notes ? '' : 'sm:even:border-l-0 sm:even:pl-0 sm:not-nth-[3n+1]:border-l sm:not-nth-[3n+1]:pl-4'}`}>
              <p className="text-[11px] text-muted">{label}</p>
              <p className="text-xs font-semibold tabular wrap-break-word">{value ?? <span className="text-muted font-normal">—</span>}</p>
            </div>
          ))}
        </div>

      </div>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {showForm && finance && (
        <PaymentForm tx={tx} companyId={c.id} currencies={data.balances.map(b => b.currency)}
          onCancel={() => setShowForm(false)}
          onSaved={text => { setShowForm(false); setMessage({ tone: 'green', text }); setReload(r => r + 1) }} />
      )}

      {showSelectedPayment && finance && selectedCurrency && (
        <Modal title={tx('Seçili siparişlere tahsilat', 'Payment for selected orders')} onClose={() => setShowSelectedPayment(false)} wide>
          <PaymentForm tx={tx} companyId={c.id} currencies={[selectedCurrency]}
            selection={{ ids: selected.map(o => o.id), currency: selectedCurrency, amount: selectedAmount }}
            onCancel={() => setShowSelectedPayment(false)}
            onSaved={text => { setShowSelectedPayment(false); setSelectedIds([]); saved(text) }} />
        </Modal>
      )}

      {orderForm && (
        <OrderForm order={orderForm === 'new' ? null : orderForm} companyId={c.id} onClose={() => setOrderForm(null)}
          onSaved={text => { setOrderForm(null); setMessage({ tone: 'green', text }); setReload(r => r + 1) }} />
      )}

      {payEdit && <PaymentEdit id={payEdit} canDelete={finance} onClose={() => setPayEdit(null)}
        onSaved={text => { setPayEdit(null); setMessage({ tone: 'green', text }); setReload(r => r + 1) }} />}
      {orderDelete && <OrderForm order={orderDelete} deleteOnly onClose={() => setOrderDelete(null)}
        onSaved={text => { setOrderDelete(null); setSelectedIds(ids => ids.filter(id => id !== orderDelete.id)); saved(text) }} />}
      {payDelete && <PaymentEdit id={payDelete} canDelete={finance} deleteOnly onClose={() => setPayDelete(null)}
        onSaved={text => { setPayDelete(null); saved(text) }} />}
      {editCompany && <CustomerForm company={c} onClose={() => setEditCompany(false)} onSaved={(_, text) => saved(text)} />}
      {contactForm && <ContactForm companyId={c.id} contact={contactForm === 'new' ? null : contactForm}
        hasPrimary={data.contacts.some(k => k.is_primary)} onClose={() => setContactForm(null)} onSaved={saved} />}
      {subForm && <SubscriptionForm companyId={c.id} sub={subForm === 'new' ? null : subForm} onClose={() => setSubForm(null)} onSaved={saved} />}

      {finance && hasAdvance && (
        <Notice tone="green">
          {tx('Bu müşterinin dağıtılmamış avansı var.', 'This customer has an unapplied advance.')}{' '}
          <button onClick={spreadAdvance} className="font-semibold underline">{tx('Avansı açık siparişlere dağıt', 'Apply it to open orders')}</button>
        </Notice>
      )}

      <div className="grid lg:grid-cols-3 items-start gap-4">
        <Card title={tx('Kişiler', 'Contacts')} icon={<UserRound size={16} color="#E8673A" />} tint={TINT.customers}
          action={finance && <button onClick={() => { setContactForm('new'); setMessage(null) }} className="flex items-center gap-1 text-xs text-brand hover:underline"><Plus size={13} /> {tx('Kişi ekle', 'Add contact')}</button>}>
          <div className="divide-y divide-line text-sm">
            {data.contacts.length === 0 && <p className="px-4 py-2.5 text-xs text-muted">{tx('Kişi yok.', 'No contacts.')}</p>}
            {data.contacts.map(k => (
              <div key={k.id} className="px-4 py-2.5 group">
                <p className="font-semibold flex items-center gap-1.5">{k.full_name} {k.is_primary && <Badge tone="brand">{tx('ana kişi', 'main contact')}</Badge>}
                  {finance && <button onClick={() => { setContactForm(k); setMessage(null) }} aria-label={tx('Düzenle', 'Edit')}
                    className="ml-auto p-1 rounded-lg text-muted hover:text-brand hover:bg-brand-soft"><Pencil size={13} /></button>}</p>
                {k.phone && <p className="text-xs text-muted flex items-center gap-1.5 mt-0.5"><Phone size={12} /> {k.phone}</p>}
                {k.email && <p className="text-xs text-muted flex items-center gap-1.5 mt-0.5"><Mail size={12} /> {k.email}</p>}
              </div>
            ))}
          </div>
        </Card>
        <Card className="min-w-0" title={<span className="inline-flex items-center gap-2">{tx('Abonelikler', 'Subscriptions')} <Badge>{subs.length}</Badge></span>} icon={<Repeat size={16} color="#E8673A" />} tint={TINT.ads}
          action={<div className="flex items-center gap-3">
            {ended.length > 0 && <label className="flex items-center gap-1.5 text-xs font-normal"><input type="checkbox" checked={showEnded} onChange={e => setShowEnded(e.target.checked)} /> {tx(`Bitenler (${ended.length})`, `Ended (${ended.length})`)}</label>}
            {finance && <button onClick={() => { setSubForm('new'); setMessage(null) }} className="flex items-center gap-1 text-xs text-brand hover:underline"><Plus size={13} /> {tx('Abonelik ekle', 'Add subscription')}</button>}
          </div>}>
          {subs.length === 0 ? <Empty>{tx('Aktif abonelik yok.', 'No active subscriptions.')}</Empty> : (
            <table className="w-full text-sm">
              <tbody>
                {subs.map(s => (
                  <tr key={s.id} className={`border-t border-hairline first:border-t-0 ${s.status === 'ended' ? 'opacity-50' : ''} ${finance ? 'cursor-pointer hover:bg-bg' : ''}`}
                    onClick={() => { if (finance) { setSubForm(s); setMessage(null) } }}>
                    <td className="px-4 py-2">
                      <p className="font-semibold">{s.service}</p>
                      <p className="text-xs text-muted">{s.responsible ?? tx('Sorumlu yok', 'No one assigned')} · {tx(`${d(s.start_date)}’den beri`, `since ${d(s.start_date)}`)}</p>
                      <p className="mt-0.5 text-xs">{s.kind === 'ads'
                        ? s.ads_pricing === 'fixed_fee' ? `${tx('Sabit', 'Fixed')} ${money(s.unit_price, s.currency, false)}` : `%${num(Number(s.ratio) * 100).replace(/,00$/, '')}${s.min_fee ? ` · ${tx('en az', 'min.')} ${money(s.min_fee, s.currency, false)}` : ''}`
                        : `${money(s.unit_price, s.currency)} / ${tx('ay', 'month')}`} · {invoiceLabel(s.invoice_type, lang)}</p>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{s.status === 'active' ? <Badge tone="green">{tx('Aktif', 'Active')}</Badge>
                      : s.status === 'paused' ? <Badge tone="amber">{tx('Durduruldu', 'Paused')}</Badge>
                        : <Badge tone="gray">{tx('Bitti', 'Ended')} {d(s.end_date)}</Badge>}
                      {finance && <Pencil size={13} className="inline ml-2 text-muted" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <CompanyAccounts companyId={c.id} canEdit={finance} />
      </div>

      <Card className="overflow-x-auto" tint={TINT.orders} icon={<ReceiptText size={16} color="#E8673A" />}
        title={`${tx('Siparişler', 'Orders')} (${orders.length})`}
        action={<div className="flex flex-wrap items-center justify-end gap-3">
          <label className="flex items-center gap-2 text-xs font-normal"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} /> {tx('Sadece ödenmemişler', 'Only unpaid')}</label>
          {finance && selectedCurrency && <Button onClick={() => setShowSelectedPayment(true)}>
            {tx('Seçilenleri tahsil et', 'Record selected payment')} ({selected.length}) · {money(selectedAmount, selectedCurrency)}
          </Button>}
        </div>}>
        {orders.length === 0 ? <Empty>{onlyOpen ? tx('Açık sipariş yok.', 'No open orders.') : tx('Sipariş yok.', 'No orders.')}</Empty> : (
          <table className="w-full text-sm min-w-[820px]">
            <THead tint="#f6f4fb">
              {finance && <th className={th}><span className="sr-only">{tx('Tahsilat için seç', 'Select for payment')}</span></th>}
              <SortTh k="date" sort={orderSort} onSort={orderToggle}>{tx('Tarih', 'Date')}</SortTh><SortTh k="due" sort={orderSort} onSort={orderToggle}>{tx('Vade', 'Due')}</SortTh><SortTh k="service" sort={orderSort} onSort={orderToggle} firstDir="asc">{tx('Hizmet', 'Service')}</SortTh><SortTh k="invoice" sort={orderSort} onSort={orderToggle} firstDir="asc">{tx('Fatura', 'Invoice')}</SortTh>
              <SortTh k="total" sort={orderSort} onSort={orderToggle} align="right">{tx('Toplam', 'Total')}</SortTh><SortTh k="paid" sort={orderSort} onSort={orderToggle} align="right">{tx('Ödenen', 'Paid')}</SortTh>
              <SortTh k="remaining" sort={orderSort} onSort={orderToggle} align="right">{tx('Kalan', 'Remaining')}</SortTh><SortTh k="status" sort={orderSort} onSort={orderToggle}>{tx('Durum', 'Status')}</SortTh>{finance && <th className={th} />}
            </THead>
            <tbody>
              {sortRows(orders, orderSort, (o, key) => ({
                date: o.order_date,
                due: o.due_date,
                service: o.service,
                invoice: invoiceLabel(o.invoice_type, lang),
                total: Number(o.total),
                paid: Number(o.paid),
                remaining: Number(o.remaining),
                status: Number(o.remaining) <= 0.05 ? 0 : Number(o.paid) > 0.05 ? 1 : o.due_date < today() ? 3 : 2,
              })[key]).map(o => (
                <tr key={o.id} className="border-t border-hairline">
                  {finance && <td className="px-3 py-2">
                    {Number(o.remaining) > 0.05 && <input type="checkbox" className="size-4 accent-brand"
                      aria-label={tx('Tahsilat için seç', 'Select for payment') + ' · ' + o.service + ' · ' + d(o.order_date)}
                      title={selectedCurrency && selectedCurrency !== o.currency ? tx('Aynı para birimindeki siparişleri seçin.', 'Select orders in the same currency.') : undefined}
                      disabled={Boolean(selectedCurrency && selectedCurrency !== o.currency)}
                      checked={selectedIds.includes(o.id)}
                      onChange={e => setSelectedIds(ids => e.target.checked ? [...ids, o.id] : ids.filter(id => id !== o.id))} />}
                  </td>}
                  <td className="px-3 py-2 whitespace-nowrap">{d(o.order_date)}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-xs">{d(o.due_date)}</td>
                  <td className="px-3 py-2">
                    <p>{o.service}</p>
                    {(o.project || o.notes) && <p className="text-xs text-muted">{[o.project, o.notes].filter(Boolean).join(' · ')}</p>}
                  </td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{invoiceLabel(o.invoice_type, lang)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{money(o.total, o.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap text-green-600">{Number(o.paid) > 0 ? money(o.paid, o.currency) : '—'}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold" style={{ color: Number(o.remaining) > 0.05 ? '#C2410C' : '#9CA3AF' }}>
                    {Number(o.remaining) > 0.05 ? money(o.remaining, o.currency) : '—'}
                  </td>
                  <td className="px-3 py-2">{payStatus(o, tx)}</td>
                  {finance && (
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      <button aria-label={tx('Düzenle', 'Edit')} title={tx('Düzenle', 'Edit')}
                        onClick={async () => { setMessage(null); const row = await loadOrder(supabase, o.id); if (row) setOrderForm(row) }}
                        className="p-1.5 rounded-lg hover:bg-brand-soft text-muted hover:text-brand"><Pencil size={15} /></button>
                      {me?.role === 'admin' && <button type="button" aria-label={tx('Siparişi sil', 'Delete order')} title={tx('Siparişi sil', 'Delete order')}
                        onClick={async () => {
                          const row = await loadOrder(supabase, o.id)
                          if (row) setOrderDelete(row)
                          else setMessage({ tone: 'red', text: tx('Sipariş bulunamadı.', 'Order not found.') })
                        }}
                        className="p-1.5 rounded-lg text-muted hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="overflow-x-auto" tint={TINT.payments} icon={<Wallet size={16} color="#16A34A" />} title={`${tx('Tahsilatlar', 'Payments')} (${data.payments.length})`}>
        {data.payments.length === 0 ? <Empty>{tx('Tahsilat yok.', 'No payments.')}</Empty> : (
          <table className="w-full text-sm min-w-[640px]">
            <THead tint="#f0fbf5" color="#166534">
              <SortTh k="date" sort={paymentSort} onSort={paymentToggle}>{tx('Tarih', 'Date')}</SortTh><SortTh k="account" sort={paymentSort} onSort={paymentToggle} firstDir="asc">{tx('Hesap', 'Account')}</SortTh><SortTh k="amount" sort={paymentSort} onSort={paymentToggle} align="right">{tx('Tutar', 'Amount')}</SortTh>
              <SortTh k="allocated" sort={paymentSort} onSort={paymentToggle} align="right">{tx('Siparişlere dağıtılan', 'Applied to orders')}</SortTh><SortTh k="note" sort={paymentSort} onSort={paymentToggle} firstDir="asc">{tx('Not', 'Note')}</SortTh>{finance && <th className={th} />}
            </THead>
            <tbody>
              {sortRows(data.payments, paymentSort, (p, key) => ({
                date: p.payment_date,
                account: p.account,
                amount: Number(p.amount),
                allocated: p.is_legacy ? null : Number(p.allocated),
                note: p.notes,
              })[key]).map(p => (
                <tr key={p.id} className="border-t border-hairline">
                  <td className="px-3 py-2 whitespace-nowrap">{d(p.payment_date)}</td>
                  <td className="px-3 py-2 text-xs">{p.account ?? '—'} {p.is_legacy && <Badge>{tx('eski kayıt', 'old record')}</Badge>}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold text-green-600">{money(p.amount, p.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap text-xs">
                    {p.is_legacy ? <span className="text-muted">{tx('Sheets’ten', 'from Sheets')}</span>
                      : Number(p.amount) - Number(p.allocated) > 0.05
                        ? <>{money(p.allocated, p.currency)} <span className="text-green-600">· {tx('avans', 'advance')} {money(Number(p.amount) - Number(p.allocated), p.currency)}</span></>
                        : money(p.allocated, p.currency)}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted">{p.notes}</td>
                  {finance && <td className="px-2 py-2 text-right whitespace-nowrap"><button onClick={() => { setMessage(null); setPayEdit(p.id) }} aria-label={tx('Düzenle', 'Edit')} title={tx('Düzenle', 'Edit')}
                    className="p-1.5 rounded-lg text-muted hover:text-brand hover:bg-brand-soft"><Pencil size={14} /></button>
                    <button type="button" disabled={p.is_legacy} onClick={() => setPayDelete(p.id)} aria-label={tx('Tahsilatı sil', 'Delete payment')}
                      title={p.is_legacy ? tx('Eski tahsilat silinemez', 'Legacy payment cannot be deleted') : tx('Tahsilatı sil', 'Delete payment')}
                      className="p-1.5 rounded-lg text-muted enabled:hover:bg-red-50 enabled:hover:text-red-700 disabled:opacity-35"><Trash2 size={14} /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  )
}

/** Tahsilat ekle: the database allocates it to open orders, oldest due date first. */
function PaymentForm({ tx, companyId, currencies, selection, onCancel, onSaved }: {
  tx: Tx; companyId: number; currencies: string[]; onCancel: () => void; onSaved: (text: string) => void
  selection?: { ids: number[]; currency: string; amount: number }
}) {
  const supabase = useMemo(() => createClient(), [])
  const [accounts, setAccounts] = useState<{ id: number; name: string; currency: string }[]>([])
  const [date, setDate] = useState(today())
  const [accountId, setAccountId] = useState('')
  const [currency, setCurrency] = useState(selection?.currency ?? (currencies.includes('TRY') || currencies.length === 0 ? 'TRY' : currencies[0]))
  const [amount, setAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [auto, setAuto] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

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

  return (
    <Card title={tx('Tahsilat ekle', 'Add payment')} icon={<Wallet size={16} color="#16A34A" />} tint={TINT.payments}>
      <div className="p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <label className="text-xs font-semibold">{tx('Tarih', 'Date')}
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={`${field} w-full mt-1`} />
        </label>
        <label className="text-xs font-semibold">{tx('Hesap', 'Account')}
          <select value={accountId} onChange={e => {
            setAccountId(e.target.value)
            const a = accounts.find(x => String(x.id) === e.target.value)
            if (!selection && a && a.currency !== 'TRY') setCurrency(a.currency)
          }} className={`${field} w-full mt-1`}>
            <option value="">{tx('Seçin', 'Choose')}</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">{tx('Para birimi', 'Currency')}
          <select value={currency} disabled={Boolean(selection)} onChange={e => setCurrency(e.target.value)} className={`${field} w-full mt-1`}>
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
      <div className="px-4 pb-4 flex flex-wrap items-center gap-3">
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
    </Card>
  )
}

