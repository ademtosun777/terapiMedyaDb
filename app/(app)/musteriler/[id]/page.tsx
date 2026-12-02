'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Building2, Phone, Mail, Wallet, ReceiptText, Repeat, Plus, Pencil } from 'lucide-react'
import { OrderForm, loadOrder, type OrderRow } from '@/components/OrderForm'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { TINT, invoiceLabel, money, num, parseAmount } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { Badge, Button, Card, Empty, Notice, PageHeader, Stat, THead, field, th } from '@/components/ui'

type Statement = {
  company: { id: number; name: string; website: string | null; notes: string | null; since: string | null
    legacy_cid: number | null; sector: string | null; city: string | null; country: string | null } | null
  contacts: { full_name: string; phone: string | null; email: string | null; is_primary: boolean }[]
  balances: { currency: string; billed: number; paid: number; remaining: number | null; overdue: number | null; advance: number }[]
  subscriptions: { id: number; service: string; kind: 'fixed' | 'ads'; currency: string; unit_price: number | null
    ads_pricing: string | null; ratio: number | null; min_fee: number | null; invoice_type: string
    start_date: string; end_date: string | null; status: string; responsible: string | null }[]
  orders: { id: number; legacy_id: number | null; order_date: string; due_date: string; period: string | null; service: string
    project: string | null; currency: string; subtotal: number; tax: number; total: number; invoice_type: string
    paid: number; remaining: number; notes: string | null; responsible: string | null }[]
  payments: { id: number; payment_date: string; currency: string; amount: number; notes: string | null
    is_legacy: boolean; account: string | null; allocated: number }[]
}

type Tx = (tr: string, en: string) => string
const today = () => new Date().toLocaleDateString('sv-SE')

function payStatus(o: Statement['orders'][number], tx: Tx) {
  if (Number(o.remaining) <= 0.05) return <Badge tone="green">{tx('Ödendi', 'Paid')}</Badge>
  if (Number(o.paid) > 0.05) return <Badge tone="amber">{tx('Kısmi', 'Partly paid')}</Badge>
  return o.due_date < today() ? <Badge tone="red">{tx('Gecikmiş', 'Overdue')}</Badge> : <Badge tone="gray">{tx('Ödenmedi', 'Unpaid')}</Badge>
}

export default function CustomerCard() {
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
  const [orderForm, setOrderForm] = useState<OrderRow | 'new' | null>(null)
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
  const hasAdvance = data.balances.some(b => Number(b.advance) > 0.05)

  return (
    <div className="space-y-4">
      <div>
        <Link href="/musteriler" className="inline-flex items-center gap-1 text-xs text-muted hover:text-brand mb-1">
          <ArrowLeft size={13} /> {tx('Müşteriler', 'Customers')}
        </Link>
        <PageHeader title={c.name} subtitle={[c.sector, c.city, c.country].filter(Boolean).join(' · ') || undefined}>
          {finance && <Button variant="ghost" onClick={() => { setOrderForm('new'); setMessage(null) }}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Sipariş ekle', 'Add order')}</span></Button>}
          {finance && <Button onClick={() => { setShowForm(v => !v); setMessage(null) }}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Tahsilat ekle', 'Add payment')}</span></Button>}
        </PageHeader>
      </div>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {showForm && finance && (
        <PaymentForm tx={tx} companyId={c.id} currencies={data.balances.map(b => b.currency)}
          onCancel={() => setShowForm(false)}
          onSaved={text => { setShowForm(false); setMessage({ tone: 'green', text }); setReload(r => r + 1) }} />
      )}

      {orderForm && (
        <OrderForm order={orderForm === 'new' ? null : orderForm} companyId={c.id} onClose={() => setOrderForm(null)}
          onSaved={text => { setOrderForm(null); setMessage({ tone: 'green', text }); setReload(r => r + 1) }} />
      )}

      {/* Balances per currency */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {data.balances.length === 0 && <Stat label={tx('Açık borç', 'Open balance')} value="—" />}
        {data.balances.map(b => (
          <Stat key={b.currency} label={`${tx('Açık borç', 'Open balance')} (${b.currency})`} value={money(b.remaining ?? 0, b.currency)}
            tone={Number(b.remaining ?? 0) > 0 ? 'red' : undefined}
            hint={tx(`Vadesi geçen ${money(b.overdue ?? 0, b.currency)} · Toplam ${money(b.billed, b.currency, false)} / ödenen ${money(b.paid, b.currency, false)}`,
              `Overdue ${money(b.overdue ?? 0, b.currency)} · Billed ${money(b.billed, b.currency, false)} / paid ${money(b.paid, b.currency, false)}`)} />
        ))}
        {data.balances.filter(b => Number(b.advance) > 0.05).map(b => (
          <Stat key={`adv-${b.currency}`} label={`${tx('Avans', 'Advance')} (${b.currency})`} value={money(b.advance, b.currency)} tone="green"
            hint={tx('Henüz bir siparişe dağıtılmamış tahsilat', 'Payment not yet applied to an order')} />
        ))}
      </div>
      {finance && hasAdvance && (
        <Notice tone="green">
          {tx('Bu müşterinin dağıtılmamış avansı var.', 'This customer has an unapplied advance.')}{' '}
          <button onClick={spreadAdvance} className="font-semibold underline">{tx('Avansı açık siparişlere dağıt', 'Apply it to open orders')}</button>
        </Notice>
      )}

      <div className="grid lg:grid-cols-3 gap-4">
        <Card title={tx('Firma bilgileri', 'Company details')} icon={<Building2 size={16} color="#E8673A" />} tint={TINT.customers}>
          <div className="divide-y divide-line text-sm">
            {c.website && <p className="px-4 py-2.5 truncate"><a href={c.website.startsWith('http') ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer" className="text-brand hover:underline">{c.website}</a></p>}
            {data.contacts.map(k => (
              <div key={k.full_name} className="px-4 py-2.5">
                <p className="font-semibold">{k.full_name} {k.is_primary && <Badge tone="brand">{tx('ana kişi', 'main contact')}</Badge>}</p>
                {k.phone && <p className="text-xs text-muted flex items-center gap-1.5 mt-0.5"><Phone size={12} /> {k.phone}</p>}
                {k.email && <p className="text-xs text-muted flex items-center gap-1.5 mt-0.5"><Mail size={12} /> {k.email}</p>}
              </div>
            ))}
            {c.notes && <p className="px-4 py-2.5 text-xs text-muted">{c.notes}</p>}
            <p className="px-4 py-2.5 text-xs text-muted">{c.since ? `${tx('Müşteri', 'Customer since')}: ${d(c.since)}` : ''}{c.legacy_cid ? ` · ${tx('Eski CID', 'Old CID')} ${c.legacy_cid}` : ''}</p>
          </div>
        </Card>

        <Card className="lg:col-span-2 overflow-x-auto" title={tx('Abonelikler', 'Subscriptions')} icon={<Repeat size={16} color="#E8673A" />} tint={TINT.ads}>
          {data.subscriptions.length === 0 ? <Empty>{tx('Abonelik yok.', 'No subscriptions.')}</Empty> : (
            <table className="w-full text-sm">
              <tbody>
                {data.subscriptions.map(s => (
                  <tr key={s.id} className="border-t border-hairline first:border-t-0">
                    <td className="px-4 py-2">
                      <p className="font-semibold">{s.service}</p>
                      <p className="text-xs text-muted">{s.responsible ?? tx('Sorumlu yok', 'No one assigned')} · {tx(`${d(s.start_date)}’den beri`, `since ${d(s.start_date)}`)}</p>
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      {s.kind === 'ads'
                        ? s.ads_pricing === 'fixed_fee' ? `${tx('Sabit', 'Fixed')} ${money(s.unit_price, s.currency, false)}` : `%${num(Number(s.ratio) * 100).replace(/,00$/, '')}${s.min_fee ? ` · ${tx('en az', 'min.')} ${money(s.min_fee, s.currency, false)}` : ''}`
                        : `${money(s.unit_price, s.currency)} / ${tx('ay', 'month')}`}
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">{invoiceLabel(s.invoice_type, lang)}</td>
                    <td className="px-3 py-2 text-right">{s.status === 'active' ? <Badge tone="green">{tx('Aktif', 'Active')}</Badge> : <Badge tone="gray">{tx('Durduruldu', 'Paused')}</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Card className="overflow-x-auto" tint={TINT.orders} icon={<ReceiptText size={16} color="#E8673A" />}
        title={`${tx('Siparişler', 'Orders')} (${orders.length})`}
        action={<label className="flex items-center gap-2 text-xs font-normal"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} /> {tx('Sadece ödenmemişler', 'Only unpaid')}</label>}>
        {orders.length === 0 ? <Empty>{onlyOpen ? tx('Açık sipariş yok.', 'No open orders.') : tx('Sipariş yok.', 'No orders.')}</Empty> : (
          <table className="w-full text-sm min-w-[820px]">
            <THead tint="#f6f4fb">
              <th className={th}>{tx('Tarih', 'Date')}</th><th className={th}>{tx('Vade', 'Due')}</th><th className={th}>{tx('Hizmet', 'Service')}</th><th className={th}>{tx('Fatura', 'Invoice')}</th>
              <th className={`${th} text-right`}>{tx('Toplam', 'Total')}</th><th className={`${th} text-right`}>{tx('Ödenen', 'Paid')}</th>
              <th className={`${th} text-right`}>{tx('Kalan', 'Remaining')}</th><th className={th}>{tx('Durum', 'Status')}</th>{finance && <th className={th} />}
            </THead>
            <tbody>
              {orders.map(o => (
                <tr key={o.id} className="border-t border-hairline">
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
                    <td className="px-2 py-2 text-right">
                      <button aria-label={tx('Düzenle', 'Edit')} title={tx('Düzenle', 'Edit')}
                        onClick={async () => { setMessage(null); const row = await loadOrder(supabase, o.id); if (row) setOrderForm(row) }}
                        className="p-1.5 rounded-lg hover:bg-brand-soft text-muted hover:text-brand"><Pencil size={15} /></button>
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
              <th className={th}>{tx('Tarih', 'Date')}</th><th className={th}>{tx('Hesap', 'Account')}</th><th className={`${th} text-right`}>{tx('Tutar', 'Amount')}</th>
              <th className={`${th} text-right`}>{tx('Siparişlere dağıtılan', 'Applied to orders')}</th><th className={th}>{tx('Not', 'Note')}</th>
            </THead>
            <tbody>
              {data.payments.map(p => (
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
function PaymentForm({ tx, companyId, currencies, onCancel, onSaved }: {
  tx: Tx; companyId: number; currencies: string[]; onCancel: () => void; onSaved: (text: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [accounts, setAccounts] = useState<{ id: number; name: string; currency: string }[]>([])
  const [date, setDate] = useState(today())
  const [accountId, setAccountId] = useState('')
  const [currency, setCurrency] = useState(currencies.includes('TRY') || currencies.length === 0 ? 'TRY' : currencies[0])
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
    const value = parseAmount(amount)
    if (!accountId) return setError(tx('Hesap seçin.', 'Choose an account.'))
    if (value === null || Number.isNaN(value) || value <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    setSaving(true)
    setError('')
    const { data, error } = await supabase.from('payments')
      .insert({ company_id: companyId, account_id: Number(accountId), payment_date: date, currency, amount: value,
        notes: notes.trim() || null, auto_allocate: auto })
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
            if (a && a.currency !== 'TRY') setCurrency(a.currency)
          }} className={`${field} w-full mt-1`}>
            <option value="">{tx('Seçin', 'Choose')}</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">{tx('Para birimi', 'Currency')}
          <select value={currency} onChange={e => setCurrency(e.target.value)} className={`${field} w-full mt-1`}>
            {[...new Set(['TRY', ...currencies, 'USD', 'EUR', 'GBP', 'AED'])].map(c => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">{tx('Tutar', 'Amount')}
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} w-full mt-1 text-right tabular`} />
        </label>
        <label className="text-xs font-semibold">{tx('Not', 'Note')}
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={tx('ör. havale, dekont no', 'e.g. transfer, receipt no')} className={`${field} w-full mt-1`} />
        </label>
      </div>
      <div className="px-4 pb-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />
          {tx('Açık siparişlere otomatik dağıt (en eski vadeden başlayarak)', 'Apply to open orders automatically (oldest due date first)')}
        </label>
        {!auto && <span className="text-xs text-muted">{tx('Dağıtılmazsa avans olarak kalır.', 'If not applied, it stays as an advance.')}</span>}
        {error && <span className="text-sm text-red-500">{error}</span>}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
          <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>
        </div>
      </div>
    </Card>
  )
}
