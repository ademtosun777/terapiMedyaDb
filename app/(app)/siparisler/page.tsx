'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Plus, Search, Pencil } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { TINT, invoiceLabel, money, periodOf } from '@/lib/format'
import { Badge, Button, Card, Empty, Notice, PageHeader, PeriodPicker, THead, field, th } from '@/components/ui'
import { OrderForm, type OrderRow } from '@/components/OrderForm'

type Row = OrderRow & { service: string; responsible: string | null; remaining: number; subscription_id: number | null }
type Status = '' | 'open' | 'overdue' | 'paid'

const today = () => new Date().toLocaleDateString('sv-SE')

export default function OrdersPage() {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const { lang, tx } = useLang()

  const [month, setMonth] = useState(periodOf())
  const [entity, setEntity] = useState('')
  const [service, setService] = useState('')
  const [status, setStatus] = useState<Status>('')
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [services, setServices] = useState<{ id: number; name: string }[]>([])
  const [editing, setEditing] = useState<Row | 'new' | null>(null)
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
    supabase.from('services').select('id, name').order('name').then(({ data }) => setServices(data ?? []))
  }, [supabase])

  // Search runs a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    let live = true
    supabase.rpc('orders_search', {
      p_month: month, p_entity: entity ? Number(entity) : null, p_service: service ? Number(service) : null,
      p_status: status || null, p_q: query || null,
    }).then(({ data, error }) => {
      if (!live) return
      setLoading(false)
      if (error) setError(error.message)
      else { setError(''); setRows(data as Row[]) }
    })
    return () => { live = false }
  }, [supabase, month, entity, service, status, query, reload])

  const refresh = () => { setLoading(true); setReload(r => r + 1) }
  const totals = rows.reduce<Record<string, { sub: number; total: number; rem: number }>>((t, r) => {
    const x = (t[r.currency] ??= { sub: 0, total: 0, rem: 0 })
    x.sub += Number(r.subtotal); x.total += Number(r.total); x.rem += Number(r.remaining) > 0.05 ? Number(r.remaining) : 0
    return t
  }, {})

  const statusBadge = (r: Row) => Number(r.remaining) <= 0.05 ? <Badge tone="green">{tx('Ödendi', 'Paid')}</Badge>
    : Number(r.paid) > 0.05 ? <Badge tone="amber">{tx('Kısmi', 'Partly paid')}</Badge>
    : (r.due_date ?? r.order_date) < today() ? <Badge tone="red">{tx('Gecikmiş', 'Overdue')}</Badge>
    : <Badge tone="gray">{tx('Ödenmedi', 'Unpaid')}</Badge>

  return (
    <>
      <PageHeader title={tx('Siparişler', 'Orders')}
        subtitle={tx('Seçilen ayın siparişleri (sipariş tarihine göre). Aylık abonelikler Aylık Borçlandır’dan gelir.', 'Orders of the chosen month (by order date). Monthly subscriptions come from Monthly Billing.')}>
        <PeriodPicker value={month} onChange={m => { setLoading(true); setMonth(m) }} />
        {finance && <Button onClick={() => { setMessage(''); setEditing('new') }}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Sipariş ekle', 'Add order')}</span></Button>}
      </PageHeader>

      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}

      <div className="bg-white rounded-2xl px-4 py-3 mb-3 flex flex-wrap items-center gap-2 border border-line">
        <div className="relative flex-1 min-w-52">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={tx('Müşteri, proje veya not ara', 'Search customer, project or note')} className={`${field} w-full pl-9`} />
        </div>
        <select value={status} onChange={e => { setLoading(true); setStatus(e.target.value as Status) }} className={field} aria-label={tx('Durum', 'Status')}>
          <option value="">{tx('Tüm durumlar', 'All statuses')}</option>
          <option value="open">{tx('Ödenmemiş', 'Unpaid')}</option>
          <option value="overdue">{tx('Vadesi geçen', 'Overdue')}</option>
          <option value="paid">{tx('Ödenmiş', 'Paid')}</option>
        </select>
        <select value={service} onChange={e => { setLoading(true); setService(e.target.value) }} className={`${field} max-w-56`} aria-label={tx('Hizmet', 'Service')}>
          <option value="">{tx('Tüm hizmetler', 'All services')}</option>
          {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={entity} onChange={e => { setLoading(true); setEntity(e.target.value) }} className={field} aria-label={tx('Şirket', 'Company')}>
          <option value="">{tx('Tüm şirketler', 'All companies')}</option>
          {entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </div>

      <Card className="overflow-x-auto">
        {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : rows.length === 0 ? <Empty>{tx('Bu filtrede sipariş yok.', 'No orders match this filter.')}</Empty> : (
          <table className="w-full text-sm min-w-[980px]">
            <THead tint={TINT.orders}>
              <th className={th}>{tx('Tarih', 'Date')}</th>
              <th className={th}>{tx('Müşteri / hizmet', 'Customer / service')}</th>
              <th className={th}>{tx('Sorumlu', 'Responsible')}</th>
              <th className={th}>{tx('Fatura', 'Invoice')}</th>
              <th className={`${th} text-right`}>{tx('KDV hariç', 'Excl. VAT')}</th>
              <th className={`${th} text-right`}>{tx('Toplam', 'Total')}</th>
              <th className={`${th} text-right`}>{tx('Kalan', 'Remaining')}</th>
              <th className={th}>{tx('Durum', 'Status')}</th>
              {finance && <th className={th} />}
            </THead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} className="border-t border-hairline hover:bg-bg">
                  <td className="px-3 py-2 whitespace-nowrap">
                    {fmtDate(r.order_date, lang)}
                    {r.due_date && r.due_date !== r.order_date && <p className="text-[11px] text-muted">{tx('vade', 'due')} {fmtDate(r.due_date, lang)}</p>}
                  </td>
                  <td className="px-3 py-2">
                    <Link href={`/musteriler/${r.company_id}`} className="font-semibold hover:text-brand">{r.company}</Link>
                    <p className="text-xs text-muted">
                      {r.service}{r.project ? ` · ${r.project}` : ''}{r.notes ? ` · ${r.notes}` : ''}
                      {r.from_billing && <> · <span className="text-sky-700">{tx('aylık borçlandırma', 'monthly billing')}</span></>}
                    </p>
                  </td>
                  <td className="px-3 py-2 text-xs">{r.responsible ?? '—'}</td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{invoiceLabel(r.invoice_type, lang)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{money(r.subtotal, r.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap">{money(r.total, r.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold" style={{ color: Number(r.remaining) > 0.05 ? '#C2410C' : '#9CA3AF' }}>
                    {Number(r.remaining) > 0.05 ? money(r.remaining, r.currency) : '—'}
                  </td>
                  <td className="px-3 py-2">{statusBadge(r)}</td>
                  {finance && (
                    <td className="px-2 py-2 text-right">
                      <button onClick={() => { setMessage(''); setEditing(r) }} aria-label={tx('Düzenle', 'Edit')} title={tx('Düzenle', 'Edit')}
                        className="p-1.5 rounded-lg hover:bg-brand-soft text-muted hover:text-brand"><Pencil size={15} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              {Object.entries(totals).map(([c, t]) => (
                <tr key={c} className="border-t border-line font-semibold">
                  <td className="px-3 py-2.5" colSpan={4}>{tx(`${rows.length} sipariş`, `${rows.length} orders`)} · {c}</td>
                  <td className="px-3 py-2.5 text-right tabular">{money(t.sub, c)}</td>
                  <td className="px-3 py-2.5 text-right tabular">{money(t.total, c)}</td>
                  <td className="px-3 py-2.5 text-right tabular" style={{ color: '#C2410C' }}>{money(t.rem, c)}</td>
                  <td colSpan={finance ? 2 : 1} />
                </tr>
              ))}
            </tfoot>
          </table>
        )}
      </Card>

      {editing && (
        <OrderForm order={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={text => { setEditing(null); setMessage(text); refresh() }} />
      )}
    </>
  )
}
