'use client'

import { PaymentForm } from '@/components/PaymentForm'

import { PagedRows } from '@/components/Pager'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Phone, Mail, Wallet, ReceiptText, Repeat, Plus, Pencil, Trash2, UserRound, MapPin, Globe, Tag, MessageCircle, FileText, CalendarDays, Share2 } from 'lucide-react'
import { OrderForm, loadOrder, type OrderRow } from '@/components/OrderForm'
import { CustomerForm, ContactForm, type CompanyRow, type ContactRow } from '@/components/CustomerForms'
import { CompanyAccounts } from '@/components/CompanyAccounts'
import { CustomerCollectionPlans } from '@/components/CollectionPlans'
import { PaymentEdit } from '@/components/PaymentEdit'
import { SubscriptionForm, type SubscriptionRow } from '@/components/SubscriptionForm'
import { PageTitle } from '@/components/PageTitle'
import { mailLink } from '@/lib/mail'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { TINT, invoiceLabel, money, num } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { AccordionCard, Badge, Button, Card, Empty, Modal, Notice, THead, th } from '@/components/ui'

type Statement = {
  company: (CompanyRow & { sector: string | null; source: string | null; city: string | null; country: string | null; first_order: string | null }) | null
  contacts: ContactRow[]
  balances: { currency: string; billed: number; paid: number; remaining: number | null; overdue: number | null; advance: number }[]
  subscriptions: (SubscriptionRow & { responsible: string | null })[]
  orders: {
    id: number; legacy_id: number | null; order_date: string; due_date: string; period: string | null; service: string
    project: string | null; currency: string; subtotal: number; tax: number; total: number; invoice_type: string
    paid: number; remaining: number; notes: string | null; responsible: string | null; cost: number | null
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

const profitColor = (v: number) => v > 0.005 ? 'text-green-600' : v < -0.005 ? 'text-red-600' : 'text-gray-400'

export default function CustomerCard() {
  const { sort: paymentSort, toggle: paymentToggle } = useSort<'date' | 'account' | 'amount' | 'allocated' | 'note'>({ key: 'date', dir: 'desc' })
  const { sort: orderSort, toggle: orderToggle } = useSort<'no' | 'date' | 'due' | 'service' | 'invoice' | 'total' | 'cost' | 'paid' | 'remaining' | 'status'>({ key: 'date', dir: 'desc' })
  const { id } = useParams<{ id: string }>()
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const { lang, tx, tn } = useLang()
  const d = (s: string | null) => fmtDate(s, lang)
  const supabase = useMemo(() => createClient(), [])
  const [data, setData] = useState<Statement | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [onlyOpen, setOnlyOpen] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [addingPlan, setAddingPlan] = useState(false)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [showSelectedPayment, setShowSelectedPayment] = useState(false)
  const [orderForm, setOrderForm] = useState<OrderRow | 'new' | null>(null)
  const [orderDelete, setOrderDelete] = useState<OrderRow | null>(null)
  const [editCompany, setEditCompany] = useState(false)
  const [contactForm, setContactForm] = useState<ContactRow | 'new' | null>(null)
  const [subForm, setSubForm] = useState<SubscriptionRow | 'new' | null>(null)
  const [subDelete, setSubDelete] = useState<SubscriptionRow | null>(null)
  const [deletingSub, setDeletingSub] = useState(false)
  const [subDeleteError, setSubDeleteError] = useState('')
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
  if (!data) return <><PageTitle>{tx('Müşteri', 'Customer')}</PageTitle><p className="text-sm text-muted">{tx('Yükleniyor…', 'Loading…')}</p></>
  if (!data.company) return <Notice tone="red">{tx('Müşteri bulunamadı.', 'Customer not found.')}</Notice>

  const c = data.company
  const orders = onlyOpen ? data.orders.filter(o => Number(o.remaining) > 0.05) : data.orders
  const selected = data.orders.filter(o => selectedIds.includes(o.id) && Number(o.remaining) > 0.05)
  const selectedCurrency = selected[0]?.currency
  // "Tümünü seç": every open order of one currency (the one already chosen, else TRY, else the first).
  const openOrders = data.orders.filter(o => Number(o.remaining) > 0.05)
  const bulkCurrency = selectedCurrency ?? (openOrders.some(o => o.currency === 'TRY') ? 'TRY' : openOrders[0]?.currency)
  const bulkIds = openOrders.filter(o => o.currency === bulkCurrency).map(o => o.id)
  const allSelected = bulkIds.length > 0 && bulkIds.every(id => selectedIds.includes(id))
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
  const serviceTotals = new Map<string, { service: string; currency: string; total: number }>()
  for (const order of data.orders) {
    const key = JSON.stringify([order.service, order.currency])
    const total = serviceTotals.get(key)?.total ?? 0
    serviceTotals.set(key, { service: order.service, currency: order.currency, total: total + Number(order.total) })
  }
  const saved = (text: string) => { setEditCompany(false); setContactForm(null); setSubForm(null); setMessage({ tone: 'green', text }); setReload(r => r + 1) }

  return (
    <div className="space-y-4">
      <PageTitle>{c.name}</PageTitle>
      <div className="rounded-2xl bg-white border border-line">
        <div className="rounded-t-2xl px-4 py-4 flex flex-wrap items-start gap-3" style={{ background: `linear-gradient(135deg, ${TINT.customers} 0%, color-mix(in srgb, #fdf1ec var(--tm), transparent) 100%)` }}>
          <Link href="/musteriler" className="p-1 rounded-lg hover:bg-white/70 mt-1" title={tx('Müşteriler', 'Customers')}><ArrowLeft size={18} /></Link>
          <div className="w-12 h-12 rounded-xl flex items-center justify-center text-base font-bold text-white flex-shrink-0"
            style={{ background: c.active ? 'var(--brand)' : 'var(--muted)' }}>
            {c.name.replace(/^(Op\.?|Prof\.?|Doç\.?|Dr\.?|Dt\.?)\s*/gi, '').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()}
          </div>
          <div className="flex-1 min-w-[240px]">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold">{c.name}</h1>
              <span className="text-xs text-gray-400 tabular">#{c.id}</span>
              {!c.active && <Badge>{tx('pasif', 'inactive')}</Badge>}
              {c.e_invoice && <Badge tone="blue">e-Fatura</Badge>}
              {c.e_archive && <Badge tone="blue">e-Arşiv</Badge>}
            </div>
            {c.legal_name && <p className="text-xs text-muted mt-0.5">{c.legal_name}</p>}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs mt-2">
              {main?.full_name && <span className="inline-flex items-center gap-1 font-semibold"><UserRound size={12} color="var(--brand)" /> <Link className="hover:text-brand" href={'/yetkililer/' + main.id}>{main.full_name}</Link></span>}
              {main?.phone && <a href={`tel:${main.phone}`} className="inline-flex items-center gap-1 hover:underline"><Phone size={12} color="var(--brand)" /> {main.phone}</a>}
              {waPhone && <a href={`https://wa.me/${waPhone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline"><MessageCircle size={12} color="color-mix(in srgb, #16A34A var(--im), #fff)" /> WhatsApp</a>}
              {main?.email && <a {...mailLink(main.email)} className="inline-flex items-center gap-1 hover:underline"><Mail size={12} color="var(--brand)" /> {main.email}</a>}
            </div>
            {(c.city || c.country || c.website || c.sector) && <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              {(c.city || c.country) && <span className="inline-flex items-center gap-1"><MapPin size={12} color="var(--brand)" /> {[c.city, c.country].filter(Boolean).join(', ')}</span>}
              {c.website && <a href={c.website.startsWith('http') ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline"><Globe size={12} color="var(--brand)" /> {c.website.replace(/^https?:\/\//, '')}</a>}
              {c.sector && <span className="inline-flex items-center gap-1 text-muted"><Tag size={12} /> {tn(c.sector)}</span>}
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
              <Link href={`/rapor/borc/${c.id}`} target="_blank" className="px-3 py-1.5 rounded-xl text-sm font-medium bg-white border border-line hover:bg-bg inline-flex items-center gap-1.5"><FileText size={14} /> {tx('Bakiye Kartı', 'Balance Statement')}</Link>
              {finance && <button onClick={() => { setEditCompany(true); setMessage(null) }} className="px-3 py-1.5 rounded-xl text-sm font-medium bg-white border border-line hover:bg-bg inline-flex items-center gap-1.5"><Pencil size={13} /> {tx('Düzenle', 'Edit')}</button>}
              {finance && <button onClick={() => { setOrderForm('new'); setMessage(null) }} className="px-3 py-1.5 rounded-xl text-sm font-medium bg-white border border-line hover:bg-bg inline-flex items-center gap-1.5"><Plus size={14} /> {tx('Sipariş', 'Order')}</button>}
              {finance && <button onClick={() => { setShowForm(true); setMessage(null) }} className="px-3 py-1.5 rounded-xl text-sm font-semibold text-white bg-brand hover:opacity-90 inline-flex items-center gap-1.5"><Plus size={14} /> {tx('Tahsilat', 'Payment')}</button>}
              {finance && <button type="button" onClick={() => setAddingPlan(true)} className="px-3 py-1.5 rounded-xl text-sm font-medium bg-white border border-line hover:bg-bg inline-flex items-center gap-1.5"><Plus size={14} /> {tx('Tahsilat Planı', 'Add Collection Plan')}</button>}
            </div>
            <div className="flex max-w-full flex-wrap justify-end gap-2">
              <div className="w-fit max-w-full px-2 py-2 text-right text-xs sm:max-w-lg">
                <p className="text-orange-700 font-semibold">{tx('Aldığı Hizmetler', 'Service totals')}</p>
                {serviceTotals.size ? (
                  <ul className="mt-1 flex flex-wrap justify-end gap-x-2 gap-y-1">
                    {[...serviceTotals.values()].sort((a, b) => a.service.localeCompare(b.service, lang)).map((row, index) => (
                      <li key={JSON.stringify([row.service, row.currency])} className="flex max-w-full items-baseline gap-2">
                        {index > 0 && <span className="text-orange-500" aria-hidden="true">|</span>}
                        <span className="text-gray-600">{tn(row.service)}:</span>
                        <span className="whitespace-nowrap tabular">{money(row.total, row.currency)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-1 text-gray-600">{tx('Henüz sipariş yok.', 'No orders yet.')}</p>}
              </div>
              <div className={`w-fit max-w-full rounded-xl px-3 py-2 text-right ${open.length ? 'debt-box bg-[#ffcebd] text-[#C2410C]' : 'bg-green-50 text-green-800'}`}>
                <p className="text-xs font-semibold">{tx('Toplam borç', 'Total due')}</p>
                <p className="text-2xl sm:text-3xl font-bold leading-tight tabular">
                  {open.length ? open.map(b => money(b.remaining, b.currency)).join(' · ') : '0'}
                </p>
                {overdue.length > 0 && (
                  <p className="mt-1 text-[11px] text-gray-600">
                    {tx('Geciken', 'Overdue')}: {overdue.map(b => money(b.overdue, b.currency)).join(' · ')} ({tx(`${overdueCount} sipariş`, `${overdueCount} ${overdueCount === 1 ? 'order' : 'orders'}`)})
                  </p>
                )}
              </div>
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
        <Modal title={tx('Tahsilat Ekle', 'Add Payment') + ' · ' + c.name} tint={TINT.payments} onClose={() => setShowForm(false)}>
          <PaymentForm tx={tx} companyId={c.id} balances={data.balances}
            onCancel={() => setShowForm(false)}
            onSaved={text => { setShowForm(false); setMessage({ tone: 'green', text }); setReload(r => r + 1) }} />
        </Modal>
      )}

      {showSelectedPayment && finance && selectedCurrency && (
        <Modal title={tx('Seçili siparişlere tahsilat', 'Payment for selected orders')} tint={TINT.payments} onClose={() => setShowSelectedPayment(false)}>
          <PaymentForm tx={tx} companyId={c.id} balances={data.balances}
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
      {finance && subDelete && <Modal title={tx('Aboneliği sil', 'Delete subscription')}
        onClose={() => { if (!deletingSub) setSubDelete(null) }}
        footer={<>
          <Button variant="ghost" disabled={deletingSub} onClick={() => setSubDelete(null)}>{tx('Vazgeç', 'Cancel')}</Button>
          <Button variant="danger" disabled={deletingSub} onClick={async () => {
            setDeletingSub(true)
            setSubDeleteError('')
            const { error } = await supabase.from('subscriptions').delete()
              .eq('id', subDelete.id).eq('company_id', c.id).select('id').single()
            setDeletingSub(false)
            if (error) {
              setSubDeleteError(error.code === '23503'
                ? tx('Bu aboneliğe bağlı sipariş veya reklam bütçesi var. Geçmişi korumak için aboneliği düzenleyip Bitir’i seçebilirsin.', 'This subscription has linked orders or ad budgets. To keep its history, edit it and choose End.')
                : error.message)
              return
            }
            setSubDelete(null)
            saved(tx('Abonelik silindi.', 'Subscription deleted.'))
          }}>{tx('Sil', 'Delete')}</Button>
        </>}>
        <p className="text-sm">{tx(`${subDelete.service} aboneliği silinsin mi?`, `Delete the ${subDelete.service} subscription?`)}</p>
        {subDeleteError && <Notice tone="red">{subDeleteError}</Notice>}
      </Modal>}

      {finance && hasAdvance && (
        <Notice tone="green">
          {tx('Bu müşterinin dağıtılmamış avansı var.', 'This customer has an unapplied advance.')}{' '}
          <button onClick={spreadAdvance} className="font-semibold underline">{tx('Avansı açık siparişlere dağıt', 'Apply it to open orders')}</button>
        </Notice>
      )}

      <div className="grid lg:grid-cols-3 items-start gap-4">
        <AccordionCard title={tx('Kişiler', 'Contacts')} count={data.contacts.length} icon={<UserRound size={16} color="var(--brand)" />} tint={TINT.customers}
          action={finance && <button onClick={() => { setContactForm('new'); setMessage(null) }} className="flex items-center gap-1 text-xs text-brand hover:underline"><Plus size={13} /> {tx('Kişi ekle', 'Add contact')}</button>}>
          <div className="divide-y divide-line text-sm">
            {data.contacts.length === 0 && <p className="px-4 py-2.5 text-xs text-muted">{tx('Kişi yok.', 'No contacts.')}</p>}
            {data.contacts.map(k => (
              <div key={k.id} className="px-4 py-2.5 group">
                <p className="font-semibold flex items-center gap-1.5"><Link className="hover:text-brand" href={'/yetkililer/' + k.id}>{k.full_name}</Link> {k.is_primary && <Badge tone="brand">{tx('Firma Ana Yetkilisi', 'Primary Company Contact')}</Badge>}{k.is_authorized && <Badge tone="blue">{tx('Firma Yetkilisi', 'Company Contact')}</Badge>}{k.is_accounting && <Badge tone="green">{tx('Muhasebe', 'Accounting')}</Badge>}
                  {finance && <button onClick={() => { setContactForm(k); setMessage(null) }} aria-label={tx('Düzenle', 'Edit')}
                    className="ml-auto p-1 rounded-lg text-muted hover:text-brand hover:bg-brand-soft"><Pencil size={13} /></button>}</p>
                {k.phone && <p className="text-xs text-muted flex items-center gap-1.5 mt-0.5"><Phone size={12} /> {k.phone}</p>}
                {k.email && <p className="text-xs text-muted flex items-center gap-1.5 mt-0.5"><Mail size={12} /> {k.email}</p>}
              </div>
            ))}
          </div>
        </AccordionCard>
        <AccordionCard title={tx('Abonelikler', 'Subscriptions')} count={data.subscriptions.length} icon={<Repeat size={16} color="var(--brand)" />} tint={TINT.ads}
          action={<div className="flex items-center gap-3">
            {ended.length > 0 && <label className="flex items-center gap-1.5 text-xs font-normal"><input type="checkbox" checked={showEnded} onChange={e => setShowEnded(e.target.checked)} /> {tx(`Bitenler (${ended.length})`, `Ended (${ended.length})`)}</label>}
            {finance && <button onClick={() => { setSubForm('new'); setMessage(null) }} className="flex items-center gap-1 text-xs text-brand hover:underline"><Plus size={13} /> {tx('Abonelik ekle', 'Add subscription')}</button>}
          </div>}>
          {subs.length === 0 ? <Empty>{tx('Aktif abonelik yok.', 'No active subscriptions.')}</Empty> : (
            <table className="w-full text-sm">
              <PagedRows columns={2} rows={subs} render={s => (
                <tr key={s.id} className={`border-t border-hairline first:border-t-0 ${s.status === 'ended' ? 'opacity-50' : ''} ${finance ? 'cursor-pointer hover:bg-bg' : ''}`}
                  onClick={() => { if (finance) { setSubForm(s); setMessage(null) } }}>
                  <td className="px-4 py-2">
                    <p className="font-semibold">{tn(s.service)}</p>
                    <p className="text-xs text-muted">{s.responsible ?? tx('Sorumlu yok', 'No one assigned')} · {tx(`${d(s.start_date)}’den beri`, `since ${d(s.start_date)}`)}</p>
                    <p className="mt-0.5 text-xs">{s.kind === 'ads'
                      ? s.ads_pricing === 'fixed_fee' ? `${tx('Sabit', 'Fixed')} ${money(s.unit_price, s.currency, false)}` : `%${num(Number(s.ratio) * 100).replace(/,00$/, '')}${s.min_fee ? ` · ${tx('en az', 'min.')} ${money(s.min_fee, s.currency, false)}` : ''}`
                      : `${money(s.unit_price, s.currency)} / ${tx('ay', 'month')}`} · {invoiceLabel(s.invoice_type, lang)}</p>
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{s.status === 'active' ? <Badge tone="green">{tx('Aktif', 'Active')}</Badge>
                    : s.status === 'paused' ? <Badge tone="amber">{tx('Durduruldu', 'Paused')}</Badge>
                      : <Badge tone="gray">{tx('Bitti', 'Ended')} {d(s.end_date)}</Badge>}
                    {finance && <span className="ml-1 inline-flex items-center gap-0.5 align-middle">
                      <button type="button" aria-label={tx('Aboneliği düzenle', 'Edit subscription')} title={tx('Aboneliği düzenle', 'Edit subscription')}
                        className="rounded-lg p-1.5 text-muted hover:bg-brand-soft hover:text-brand"
                        onClick={event => { event.stopPropagation(); setSubForm(s); setMessage(null) }}><Pencil size={13} /></button>
                      <button type="button" aria-label={tx('Aboneliği sil', 'Delete subscription')} title={tx('Aboneliği sil', 'Delete subscription')}
                        className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-red-700"
                        onClick={event => {
                          event.stopPropagation()
                          setSubDeleteError('')
                          setMessage(null)
                          setSubDelete(s)
                        }}><Trash2 size={13} /></button>
                    </span>}</td>
                </tr>
              )} />
            </table>
          )}
        </AccordionCard>
        <CompanyAccounts companyId={c.id} canEdit={finance} />
      </div>

      {finance && <CustomerCollectionPlans key={c.id} companyId={c.id} revision={reload}
        adding={addingPlan} onCloseAdd={() => setAddingPlan(false)} onPayment={saved} />}
      <Card className="overflow-x-auto" tint={TINT.orders} icon={<ReceiptText size={16} color="var(--brand)" />}
        title={`${tx('Siparişler', 'Orders')} (${orders.length})`}
        action={<div className="flex flex-wrap items-center justify-end gap-3">
          <label className="flex items-center gap-2 text-xs font-normal"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} /> {tx('Sadece ödenmemişler', 'Only unpaid')}</label>
          {finance && selectedCurrency && <Button onClick={() => setShowSelectedPayment(true)}>
            {tx('Seçilenleri tahsil et', 'Record selected payment')} ({selected.length}) · {money(selectedAmount, selectedCurrency)}
          </Button>}
        </div>}>
        {orders.length === 0 ? <Empty>{onlyOpen ? tx('Açık sipariş yok.', 'No open orders.') : tx('Sipariş yok.', 'No orders.')}</Empty> : (
          <table className="w-full text-sm min-w-[820px]">
            <THead tint="color-mix(in srgb, #f6f4fb var(--tm), transparent)">
              {finance && <th className={th}>{bulkIds.length > 0 && <input type="checkbox" className="size-4 accent-brand"
                checked={allSelected} onChange={e => setSelectedIds(e.target.checked ? bulkIds : [])}
                aria-label={tx(`Tüm açık ${bulkCurrency} siparişleri seç`, `Select all open ${bulkCurrency} orders`)}
                title={tx(`Tüm açık ${bulkCurrency} siparişleri seç`, `Select all open ${bulkCurrency} orders`)} />}</th>}
              <SortTh k="no" sort={orderSort} onSort={orderToggle}>{tx('ID', 'ID')}</SortTh><SortTh k="date" sort={orderSort} onSort={orderToggle}>{tx('Tarih', 'Date')}</SortTh><SortTh k="due" sort={orderSort} onSort={orderToggle}>{tx('Vade', 'Due')}</SortTh><SortTh k="service" sort={orderSort} onSort={orderToggle} firstDir="asc">{tx('Hizmet', 'Service')}</SortTh><SortTh k="invoice" sort={orderSort} onSort={orderToggle} firstDir="asc">{tx('Fatura', 'Invoice')}</SortTh>
              <SortTh k="total" sort={orderSort} onSort={orderToggle} align="right">{tx('Toplam', 'Total')}</SortTh>{finance && <SortTh k="cost" sort={orderSort} onSort={orderToggle} align="right">{tx('Maliyet', 'Cost')}</SortTh>}<SortTh k="paid" sort={orderSort} onSort={orderToggle} align="right">{tx('Ödenen', 'Paid')}</SortTh>
              <SortTh k="remaining" sort={orderSort} onSort={orderToggle} align="right">{tx('Kalan', 'Remaining')}</SortTh><SortTh k="status" sort={orderSort} onSort={orderToggle}>{tx('Durum', 'Status')}</SortTh>{finance && <th className={th} />}
            </THead>
            <PagedRows columns={finance ? 12 : 9} rows={sortRows(orders, orderSort, (o, key) => ({
              no: o.legacy_id ?? o.id, date: o.order_date,
              due: o.due_date,
              service: o.service,
              invoice: invoiceLabel(o.invoice_type, lang),
              total: Number(o.total),
              cost: Number(o.cost ?? 0),
              paid: Number(o.paid),
              remaining: Number(o.remaining),
              status: Number(o.remaining) <= 0.05 ? 0 : Number(o.paid) > 0.05 ? 1 : o.due_date < today() ? 3 : 2,
            })[key])} render={o => (
              <tr key={o.id} className="border-t border-hairline">
                {finance && <td className="px-3 py-2">
                  {Number(o.remaining) > 0.05 && <input type="checkbox" className="size-4 accent-brand"
                    aria-label={tx('Tahsilat için seç', 'Select for payment') + ' · ' + o.service + ' · ' + d(o.order_date)}
                    title={selectedCurrency && selectedCurrency !== o.currency ? tx('Aynı para birimindeki siparişleri seçin.', 'Select orders in the same currency.') : undefined}
                    disabled={Boolean(selectedCurrency && selectedCurrency !== o.currency)}
                    checked={selectedIds.includes(o.id)}
                    onChange={e => setSelectedIds(ids => e.target.checked ? [...ids, o.id] : ids.filter(id => id !== o.id))} />}
                </td>}
                <td className="px-3 py-2 text-xs tabular text-muted">#{o.legacy_id ?? o.id}</td>
                <td className="px-3 py-2 whitespace-nowrap">{d(o.order_date)}</td>
                <td className="px-3 py-2 whitespace-nowrap text-xs">{d(o.due_date)}</td>
                <td className="px-3 py-2">
                  <p>{tn(o.service)}</p>
                  {(o.project || o.notes) && <p className="text-xs text-muted">{[o.project, o.notes].filter(Boolean).join(' · ')}</p>}
                </td>
                <td className="px-3 py-2 text-xs whitespace-nowrap">{invoiceLabel(o.invoice_type, lang)}</td>
                <td className="px-3 py-2 text-right tabular whitespace-nowrap">
                  <p>{money(o.total, o.currency)}</p>
                  {Number(o.tax) > 0 && <p className="text-[11px] text-[#5b45a8]">{tx('KDV:', 'VAT:')} {money(o.tax, o.currency)}</p>}
                </td>
                {finance && <td className="px-3 py-2 text-right tabular whitespace-nowrap">
                  {<>
                    <p className="text-[#2f80d8]">{Number(o.cost) ? money(o.cost, o.currency) : <span className="text-muted">—</span>}</p>
                    <p className={`text-[11px] ${profitColor(Number(o.subtotal) - Number(o.cost))}`}>{tx('Kâr:', 'Profit:')} {money(Number(o.subtotal) - Number(o.cost), o.currency)}</p>
                  </>}
                </td>}
                <td className="px-3 py-2 text-right tabular whitespace-nowrap text-green-600">{Number(o.paid) > 0 ? money(o.paid, o.currency) : '—'}</td>
                <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold" style={{ color: Number(o.remaining) > 0.05 ? 'var(--c-orange)' : 'var(--muted)' }}>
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
            )} />
          </table>
        )}
      </Card>

      <Card className="overflow-x-auto" tint={TINT.payments} icon={<Wallet size={16} color="color-mix(in srgb, #16A34A var(--im), #fff)" />} title={`${tx('Tahsilatlar', 'Payments')} (${data.payments.length})`}>
        {data.payments.length === 0 ? <Empty>{tx('Tahsilat yok.', 'No payments.')}</Empty> : (
          <table className="w-full text-sm min-w-[640px]">
            <THead tint="color-mix(in srgb, #f0fbf5 var(--tm), transparent)" color="color-mix(in srgb, #166534 var(--im), #fff)">
              <SortTh k="date" sort={paymentSort} onSort={paymentToggle}>{tx('Tarih', 'Date')}</SortTh><SortTh k="account" sort={paymentSort} onSort={paymentToggle} firstDir="asc">{tx('Hesap', 'Account')}</SortTh><SortTh k="amount" sort={paymentSort} onSort={paymentToggle} align="right">{tx('Tutar', 'Amount')}</SortTh>
              <SortTh k="allocated" sort={paymentSort} onSort={paymentToggle} align="right">{tx('Siparişlere dağıtılan', 'Applied to orders')}</SortTh><SortTh k="note" sort={paymentSort} onSort={paymentToggle} firstDir="asc">{tx('Not', 'Note')}</SortTh>{finance && <th className={th} />}
            </THead>
            <PagedRows columns={finance ? 6 : 5} rows={sortRows(data.payments, paymentSort, (p, key) => ({
              date: p.payment_date,
              account: p.account,
              amount: Number(p.amount),
              allocated: p.is_legacy ? null : Number(p.allocated),
              note: p.notes,
            })[key])} render={p => (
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
            )} />
          </table>
        )}
      </Card>
    </div>
  )
}
