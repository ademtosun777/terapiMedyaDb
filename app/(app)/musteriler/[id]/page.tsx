'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Building2, Phone, Mail, Wallet, ReceiptText, Repeat, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { INVOICE_LABEL, TINT, money, num, parseAmount } from '@/lib/format'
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

const d = (s: string | null) => (s ? new Date(s).toLocaleDateString('tr-TR') : '—')
const today = () => new Date().toLocaleDateString('sv-SE')

function payStatus(o: Statement['orders'][number]) {
  if (Number(o.remaining) <= 0.05) return <Badge tone="green">Ödendi</Badge>
  if (Number(o.paid) > 0.05) return <Badge tone="amber">Kısmi</Badge>
  return o.due_date < today() ? <Badge tone="red">Gecikmiş</Badge> : <Badge tone="gray">Ödenmedi</Badge>
}

export default function CustomerCard() {
  const { id } = useParams<{ id: string }>()
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const supabase = useMemo(() => createClient(), [])
  const [data, setData] = useState<Statement | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [onlyOpen, setOnlyOpen] = useState(true)
  const [showForm, setShowForm] = useState(false)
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
    else { setMessage({ tone: 'green', text: 'Avans açık siparişlere dağıtıldı.' }); setReload(r => r + 1) }
  }

  if (error) return <Notice tone="red">{error}</Notice>
  if (!data) return <p className="text-sm text-muted">Yükleniyor…</p>
  if (!data.company) return <Notice tone="red">Müşteri bulunamadı.</Notice>

  const c = data.company
  const orders = onlyOpen ? data.orders.filter(o => Number(o.remaining) > 0.05) : data.orders
  const hasAdvance = data.balances.some(b => Number(b.advance) > 0.05)

  return (
    <div className="space-y-4">
      <div>
        <Link href="/musteriler" className="inline-flex items-center gap-1 text-xs text-muted hover:text-brand mb-1">
          <ArrowLeft size={13} /> Müşteriler
        </Link>
        <PageHeader title={c.name} subtitle={[c.sector, c.city, c.country].filter(Boolean).join(' · ') || undefined}>
          {finance && <Button onClick={() => { setShowForm(v => !v); setMessage(null) }}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> Tahsilat ekle</span></Button>}
        </PageHeader>
      </div>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {showForm && finance && (
        <PaymentForm companyId={c.id} currencies={data.balances.map(b => b.currency)}
          onCancel={() => setShowForm(false)}
          onSaved={text => { setShowForm(false); setMessage({ tone: 'green', text }); setReload(r => r + 1) }} />
      )}

      {/* Balances per currency */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {data.balances.length === 0 && <Stat label="Açık borç" value="—" />}
        {data.balances.map(b => (
          <Stat key={b.currency} label={`Açık borç (${b.currency})`} value={money(b.remaining ?? 0, b.currency)}
            tone={Number(b.remaining ?? 0) > 0 ? 'red' : undefined}
            hint={`Vadesi geçen ${money(b.overdue ?? 0, b.currency)} · Toplam ${money(b.billed, b.currency, false)} / ödenen ${money(b.paid, b.currency, false)}`} />
        ))}
        {data.balances.filter(b => Number(b.advance) > 0.05).map(b => (
          <Stat key={`adv-${b.currency}`} label={`Avans (${b.currency})`} value={money(b.advance, b.currency)} tone="green"
            hint="Henüz bir siparişe dağıtılmamış tahsilat" />
        ))}
      </div>
      {finance && hasAdvance && (
        <Notice tone="green">
          Bu müşterinin dağıtılmamış avansı var. <button onClick={spreadAdvance} className="font-semibold underline">Avansı açık siparişlere dağıt</button>
        </Notice>
      )}

      <div className="grid lg:grid-cols-3 gap-4">
        <Card title="Firma bilgileri" icon={<Building2 size={16} color="#E8673A" />} tint={TINT.customers}>
          <div className="divide-y divide-line text-sm">
            {c.website && <p className="px-4 py-2.5 truncate"><a href={c.website.startsWith('http') ? c.website : `https://${c.website}`} target="_blank" rel="noreferrer" className="text-brand hover:underline">{c.website}</a></p>}
            {data.contacts.map(k => (
              <div key={k.full_name} className="px-4 py-2.5">
                <p className="font-semibold">{k.full_name} {k.is_primary && <Badge tone="brand">ana kişi</Badge>}</p>
                {k.phone && <p className="text-xs text-muted flex items-center gap-1.5 mt-0.5"><Phone size={12} /> {k.phone}</p>}
                {k.email && <p className="text-xs text-muted flex items-center gap-1.5 mt-0.5"><Mail size={12} /> {k.email}</p>}
              </div>
            ))}
            {c.notes && <p className="px-4 py-2.5 text-xs text-muted">{c.notes}</p>}
            <p className="px-4 py-2.5 text-xs text-muted">{c.since ? `Müşteri: ${d(c.since)}` : ''}{c.legacy_cid ? ` · Eski CID ${c.legacy_cid}` : ''}</p>
          </div>
        </Card>

        <Card className="lg:col-span-2 overflow-x-auto" title="Abonelikler" icon={<Repeat size={16} color="#E8673A" />} tint={TINT.ads}>
          {data.subscriptions.length === 0 ? <Empty>Abonelik yok.</Empty> : (
            <table className="w-full text-sm">
              <tbody>
                {data.subscriptions.map(s => (
                  <tr key={s.id} className="border-t border-hairline first:border-t-0">
                    <td className="px-4 py-2">
                      <p className="font-semibold">{s.service}</p>
                      <p className="text-xs text-muted">{s.responsible ?? 'Sorumlu yok'} · {d(s.start_date)}’den beri</p>
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">
                      {s.kind === 'ads'
                        ? s.ads_pricing === 'fixed_fee' ? `Sabit ${money(s.unit_price, s.currency, false)}` : `%${num(Number(s.ratio) * 100).replace(/,00$/, '')}${s.min_fee ? ` · en az ${money(s.min_fee, s.currency, false)}` : ''}`
                        : `${money(s.unit_price, s.currency)} / ay`}
                    </td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">{INVOICE_LABEL[s.invoice_type]}</td>
                    <td className="px-3 py-2 text-right">{s.status === 'active' ? <Badge tone="green">Aktif</Badge> : <Badge tone="gray">Durduruldu</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      <Card className="overflow-x-auto" tint={TINT.orders} icon={<ReceiptText size={16} color="#E8673A" />}
        title={`Siparişler (${orders.length})`}
        action={<label className="flex items-center gap-2 text-xs font-normal"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} /> Sadece ödenmemişler</label>}>
        {orders.length === 0 ? <Empty>{onlyOpen ? 'Açık sipariş yok.' : 'Sipariş yok.'}</Empty> : (
          <table className="w-full text-sm min-w-[820px]">
            <THead tint="#f6f4fb">
              <th className={th}>Tarih</th><th className={th}>Vade</th><th className={th}>Hizmet</th><th className={th}>Fatura</th>
              <th className={`${th} text-right`}>Toplam</th><th className={`${th} text-right`}>Ödenen</th>
              <th className={`${th} text-right`}>Kalan</th><th className={th}>Durum</th>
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
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{INVOICE_LABEL[o.invoice_type]}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{money(o.total, o.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap text-green-600">{Number(o.paid) > 0 ? money(o.paid, o.currency) : '—'}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold" style={{ color: Number(o.remaining) > 0.05 ? '#C2410C' : '#9CA3AF' }}>
                    {Number(o.remaining) > 0.05 ? money(o.remaining, o.currency) : '—'}
                  </td>
                  <td className="px-3 py-2">{payStatus(o)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card className="overflow-x-auto" tint={TINT.payments} icon={<Wallet size={16} color="#16A34A" />} title={`Tahsilatlar (${data.payments.length})`}>
        {data.payments.length === 0 ? <Empty>Tahsilat yok.</Empty> : (
          <table className="w-full text-sm min-w-[640px]">
            <THead tint="#f0fbf5" color="#166534">
              <th className={th}>Tarih</th><th className={th}>Hesap</th><th className={`${th} text-right`}>Tutar</th>
              <th className={`${th} text-right`}>Siparişlere dağıtılan</th><th className={th}>Not</th>
            </THead>
            <tbody>
              {data.payments.map(p => (
                <tr key={p.id} className="border-t border-hairline">
                  <td className="px-3 py-2 whitespace-nowrap">{d(p.payment_date)}</td>
                  <td className="px-3 py-2 text-xs">{p.account ?? '—'} {p.is_legacy && <Badge>eski kayıt</Badge>}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold text-green-600">{money(p.amount, p.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap text-xs">
                    {p.is_legacy ? <span className="text-muted">Sheets’ten</span>
                      : Number(p.amount) - Number(p.allocated) > 0.05
                        ? <>{money(p.allocated, p.currency)} <span className="text-green-600">· avans {money(Number(p.amount) - Number(p.allocated), p.currency)}</span></>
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
function PaymentForm({ companyId, currencies, onCancel, onSaved }: {
  companyId: number; currencies: string[]; onCancel: () => void; onSaved: (text: string) => void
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
    if (!accountId) return setError('Hesap seçin.')
    if (value === null || Number.isNaN(value) || value <= 0) return setError('Geçerli bir tutar yazın.')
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
      ? `${money(value, currency)} tahsilat kaydedildi. ${money(value - adv, currency)} açık siparişlere dağıtıldı, ${money(adv, currency)} avans olarak kaldı.`
      : `${money(value, currency)} tahsilat kaydedildi ve açık siparişlere dağıtıldı.`)
  }

  return (
    <Card title="Tahsilat ekle" icon={<Wallet size={16} color="#16A34A" />} tint={TINT.payments}>
      <div className="p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <label className="text-xs font-semibold">Tarih
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={`${field} w-full mt-1`} />
        </label>
        <label className="text-xs font-semibold">Hesap
          <select value={accountId} onChange={e => {
            setAccountId(e.target.value)
            const a = accounts.find(x => String(x.id) === e.target.value)
            if (a && a.currency !== 'TRY') setCurrency(a.currency)
          }} className={`${field} w-full mt-1`}>
            <option value="">Seçin</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">Para birimi
          <select value={currency} onChange={e => setCurrency(e.target.value)} className={`${field} w-full mt-1`}>
            {[...new Set(['TRY', ...currencies, 'USD', 'EUR', 'GBP', 'AED'])].map(c => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">Tutar
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} w-full mt-1 text-right tabular`} />
        </label>
        <label className="text-xs font-semibold">Not
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="ör. havale, dekont no" className={`${field} w-full mt-1`} />
        </label>
      </div>
      <div className="px-4 pb-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} />
          Açık siparişlere otomatik dağıt (en eski vadeden başlayarak)
        </label>
        {!auto && <span className="text-xs text-muted">Dağıtılmazsa avans olarak kalır.</span>}
        {error && <span className="text-sm text-red-500">{error}</span>}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={saving}>Vazgeç</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</Button>
        </div>
      </div>
    </Card>
  )
}
