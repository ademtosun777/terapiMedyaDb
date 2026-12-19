'use client'

import { SortTh, useSort } from '@/components/SortTh'
import { FilterSelect } from '@/components/FilterSelect'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Plus, Search, Pencil, Trash2, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { TINT, money } from '@/lib/format'
import { Badge, Button, Card, Empty, Notice, PageHeader, THead, field, th } from '@/components/ui'
import { DateRangeFilter, defaultRange, rangeDates, type Range } from '@/components/DateRange'
import { PlannedOrders } from '@/components/PlannedOrders'
import { OrderForm, loadOrder, type OrderRow } from '@/components/OrderForm'
import { DEFAULT_PAGE_SIZE, Pager } from '@/components/Pager'

type Row = OrderRow & {
  service: string; responsible: string | null; remaining: number
  primary_contact: string | null; tax_rate: number; completed_date: string | null; done: boolean
}
type Status = '' | 'open' | 'overdue' | 'paid'
type Totals = { currency: string; subtotal: number; total: number; remaining: number | null; n: number; cost: number }
const CUR_ORDER = (c: string) => { const i = ['TRY', 'USD', 'EUR', 'GBP'].indexOf(c); return i < 0 ? 9 : i }

const today = () => new Date().toLocaleDateString('sv-SE')

const profitColor = (v: number) => v > 0.005 ? 'text-green-600' : v < -0.005 ? 'text-red-600' : 'text-gray-400'

export default function OrdersPage() {
  return <Suspense><OrdersList /></Suspense>
}

function OrdersList() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const requestedOrder = useSearchParams().get('duzenle')
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const { lang, tx, tn } = useLang()

  const [tab, setTab] = useState<'orders' | 'planned'>('orders')
  const [range, setRange] = useState<Range>(defaultRange('all'))
  const { sort, toggle } = useSort<'id' | 'date' | 'customer' | 'service' | 'person' | 'total' | 'paid' | 'remaining' | 'status'>({ key: 'date', dir: 'desc' })
  const [page, setPage] = useState(0)
  const [count, setCount] = useState(0)
  const [totals, setTotals] = useState<Totals[]>([])
  const [rates, setRates] = useState<Record<string, number>>({})
  const rateKey = totals.map(t => t.currency).filter(c => c !== 'TRY').sort().join(',')
  useEffect(() => {
    if (!rateKey) return
    let live = true
    supabase.from('exchange_rates').select('currency,rate_try,rate_date').in('currency', rateKey.split(','))
      .order('rate_date', { ascending: false }).limit(200).then(({ data }) => {
        if (!live || !data) return
        const next: Record<string, number> = {}
        for (const row of data) if (next[row.currency] === undefined) next[row.currency] = Number(row.rate_try)
        setRates(next)
      })
    return () => { live = false }
  }, [rateKey, supabase])
  const [entity, setEntity] = useState('')
  const [service, setService] = useState('')
  const [currency, setCurrency] = useState('')
  const [currencies, setCurrencies] = useState<{ code: string }[]>([])
  const [status, setStatus] = useState<Status>('')
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [services, setServices] = useState<{ id: number; name: string }[]>([])
  const [editing, setEditing] = useState<OrderRow | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Row | null>(null)
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!finance || !requestedOrder || !/^\d+$/.test(requestedOrder)) return
    let live = true
    loadOrder(supabase, Number(requestedOrder)).then(order => {
      if (!live) return
      if (order) setEditing(order)
      else setMessage(tx('Sipariş bulunamadı.', 'Order not found.'))
      router.replace('/siparisler', { scroll: false })
    })
    return () => { live = false }
  }, [finance, requestedOrder, router, supabase, tx])

  useEffect(() => {
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
    supabase.from('services').select('id, name').order('name').then(({ data }) => setServices(data ?? []))
    supabase.from('currencies').select('code').order('code').then(({ data }) => setCurrencies(data ?? []))
  }, [supabase])

  // Search runs a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    let live = true
    const { from, to } = rangeDates(range)
    const filter = {
      p_from: from, p_to: to, p_entity: entity ? Number(entity) : null, p_service: service ? Number(service) : null,
      p_status: status || null, p_q: query || null, p_currency: currency || null,
    }
    Promise.all([
      supabase.rpc('orders_list_page_by_currency', { ...filter, p_limit: DEFAULT_PAGE_SIZE, p_offset: page * DEFAULT_PAGE_SIZE, p_sort: sort.key, p_direction: sort.dir }),
      supabase.rpc('orders_totals_by_currency', filter),
    ]).then(([list, sums]) => {
      if (!live) return
      setLoading(false)
      if (list.error) return setError(list.error.message)
      if (sums.error) return setError(sums.error.message)
      setError('')
      const data = list.data as (Row & { total_count: number })[]
      setRows(data)
      setCount(Number(data[0]?.total_count ?? 0))
      setTotals((sums.data as Totals[]) ?? [])
    })
    return () => { live = false }
  }, [supabase, range, page, entity, service, currency, status, query, reload, sort])

  const refresh = () => { setLoading(true); setReload(r => r + 1) }
  // Any filter change goes back to the first page.
  const change = (fn: () => void) => { setLoading(true); setPage(0); fn() }

  const statusBadge = (r: Row) => Number(r.remaining) <= 0.05 ? <Badge tone="green">{tx('Ödendi', 'Paid')}</Badge>
    : Number(r.paid) > 0.05 ? <Badge tone="amber">{tx('Kısmi', 'Partly paid')}</Badge>
      : (r.due_date ?? r.order_date) < today() ? <Badge tone="red">{tx('Gecikmiş', 'Overdue')}</Badge>
        : <Badge tone="gray">{tx('Ödenmedi', 'Unpaid')}</Badge>

  return (
    <>
      <PageHeader title={tx('Siparişler', 'Orders')}
        subtitle={tx('En yeni siparişler üstte, sayfada 50 kayıt. Aylık abonelikler Aylık Borçlandır’dan gelir.', 'Newest orders first, 50 per page. Monthly subscriptions come from Monthly Billing.')}>
        <div className="flex gap-1 p-1 rounded-xl bg-white border border-line">
          {([['orders', 'Siparişler', 'Orders'], ['planned', 'Planlanan', 'Planned']] as const).map(([k, tr, en]) => (
            <button key={k} onClick={() => setTab(k)} className="px-3 py-1.5 rounded-lg text-xs font-semibold"
              style={tab === k ? { background: 'var(--brand)', color: 'var(--on-brand)' } : { color: 'color-mix(in srgb, #4A4A4A var(--im), #fff)' }}>{tx(tr, en)}</button>
          ))}
        </div>
        {finance && tab === 'orders' && <Button onClick={() => { setMessage(''); setEditing('new') }}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Sipariş ekle', 'Add order')}</span></Button>}
      </PageHeader>

      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}

      {tab === 'planned' ? <PlannedOrders canEdit={finance} onConverted={text => { setMessage(text); setTab('orders'); refresh() }} /> : <>
        {(() => {
          const sorted = [...totals].sort((a, b) => CUR_ORDER(a.currency) - CUR_ORDER(b.currency))
          const rate = (c: string) => c === 'TRY' ? 1 : rates[c]
          const missing = sorted.some(t => !rate(t.currency))
          const sum = (pick: (t: Totals) => number) => sorted.reduce((acc, t) => acc + pick(t) * (rate(t.currency) ?? 0), 0)
          const Line = ({ label, value, className = '' }: { label: string; value: string; className?: string }) =>
            <div className="flex justify-between gap-3"><span className="text-gray-500">{label}</span><span className={`tabular ${className}`}>{value}</span></div>
          const Box = ({ title, total, subtotal, open, cost, currency, accent }: { title: string; total: number; subtotal: number; open: number; cost: number; currency: string; accent?: boolean }) => {
            const profit = subtotal - cost
            return <div className={`min-w-[11rem] flex-1 rounded-xl border px-3 py-2 text-[11px] ${accent ? 'border-[#5b45a8]/30 bg-[#f6f3fc]' : 'border-line bg-white'}`}>
              <p className="text-[11px] font-semibold text-gray-600">{title}</p>
              <p className="mb-1 text-base font-bold tabular">{money(total, currency)}</p>
              <Line label={tx('KDV hariç', 'Excl. VAT')} value={money(subtotal, currency)} />
              <Line label={tx('Kalan', 'Open')} value={money(open, currency)} className={open > 0.05 ? 'font-semibold text-orange-800' : ''} />
              {finance && <Line label={tx('Maliyet', 'Cost')} value={money(cost, currency)} className="text-[#2f80d8]" />}
              {finance && <Line label={tx('Kâr', 'Profit')} value={money(profit, currency)} className={`font-semibold ${profit > 0.005 ? 'text-green-700' : profit < -0.005 ? 'text-red-700' : 'text-gray-500'}`} />}
            </div>
          }
          return <div className="mb-3 flex flex-wrap gap-2">
            <div className="min-w-[9rem] rounded-xl border border-line px-3 py-2" style={{ background: TINT.orders }}>
              <p className="text-[11px] font-semibold text-gray-600">{tx('Sipariş sayısı', 'Order count')}</p>
              <p className="text-base font-bold tabular">{count.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB')}</p>
              <p className="text-[11px] text-gray-600">{tx('Seçili filtreye göre', 'Based on current filters')}</p>
            </div>
            {sorted.map(t => <Box key={t.currency} title={t.currency} currency={t.currency} total={Number(t.total)} subtotal={Number(t.subtotal)}
              open={Number(t.remaining ?? 0)} cost={Number(t.cost)} />)}
            {sorted.length > 1 && <Box accent currency="TRY" title={missing ? tx('TRY karşılığı (kur bekleniyor)', 'TRY equivalent (loading rates)') : tx('Toplam · TRY karşılığı (güncel kur)', 'Total · TRY equivalent (latest rate)')}
              total={sum(t => Number(t.total))} subtotal={sum(t => Number(t.subtotal))} open={sum(t => Number(t.remaining ?? 0))} cost={sum(t => Number(t.cost))} />}
          </div>
        })()}
        <div className="mb-3"><DateRangeFilter value={range} onChange={r => change(() => setRange(r))} /></div>

        <div className="bg-white rounded-2xl px-4 py-3 mb-3 flex flex-wrap items-center gap-2 border border-line">
          <div className="relative flex-1 min-w-52">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input type="search" autoComplete="off" value={q} onChange={e => { setPage(0); setQ(e.target.value) }} placeholder={tx('Müşteri, proje veya not ara', 'Search customer, project or note')} className={`${field} w-full pl-9`} />
          </div>
          <FilterSelect value={status} onChange={value => change(() => setStatus(value as Status))} className={field} aria-label={tx('Durum', 'Status')}>
            <option value="">{tx('Tüm durumlar', 'All statuses')}</option>
            <option value="open">{tx('Ödenmemiş', 'Unpaid')}</option>
            <option value="overdue">{tx('Vadesi geçen', 'Overdue')}</option>
            <option value="paid">{tx('Ödenmiş', 'Paid')}</option>
          </FilterSelect>
          <FilterSelect value={service} onChange={value => change(() => setService(value))} className={`${field} max-w-56`} aria-label={tx('Hizmet', 'Service')}>
            <option value="">{tx('Tüm hizmetler', 'All services')}</option>
            {services.map(s => <option key={s.id} value={s.id}>{tn(s.name)}</option>)}
          </FilterSelect>
          <FilterSelect value={entity} onChange={value => change(() => setEntity(value))} className={field} aria-label={tx('Şirket', 'Company')}>
            <option value="">{tx('Tüm şirketler', 'All companies')}</option>
            {entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
          </FilterSelect>
          <FilterSelect value={currency} onChange={value => change(() => setCurrency(value))} className={field} aria-label={tx('Para birimi', 'Currency')}>
            <option value="">{tx('Tüm para birimleri', 'All currencies')}</option>
            {currencies.map(({ code }) => <option key={code} value={code}>{code}</option>)}
          </FilterSelect>
        </div>

        <Card className="overflow-x-auto">
          {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : rows.length === 0 ? <Empty>{tx('Bu filtrede sipariş yok.', 'No orders match this filter.')}</Empty> : (
            <table className="w-full text-sm min-w-[980px]">
              <THead tint={TINT.orders}>
                <SortTh k="id" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))}>{tx('ID', 'ID')}</SortTh>
                <SortTh k="date" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))}>{tx('Tarih', 'Date')}</SortTh>
                <SortTh k="customer" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
                <SortTh k="service" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))} firstDir="asc">{tx('Verilen hizmet', 'Service')}</SortTh>
                <SortTh k="person" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))} firstDir="asc">{tx('Sorumlu', 'Responsible')}</SortTh>
                <SortTh k="total" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))} align="right">{tx('KDV’li fiyat', 'Price incl. VAT')}</SortTh>
                {finance && <th className={th + ' text-right'} scope="col">{tx('Maliyet', 'Cost')}</th>}
                <SortTh k="paid" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))} align="right">{tx('Ödenen tutar', 'Amount paid')}</SortTh>
                <SortTh k="remaining" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))} align="right">{tx('Kalan tutar', 'Amount due')}</SortTh>
                <SortTh k="status" sort={sort} onSort={(k, dir) => change(() => toggle(k, dir))}>{tx('Durum', 'Status')}</SortTh>
                {finance && <th className={th} scope="col"><span className="sr-only">{tx('Düzenle', 'Edit')}</span></th>}
              </THead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className="border-t border-hairline hover:bg-bg">
                    <td className="px-3 py-2 align-middle text-xs tabular text-muted">#{r.legacy_id ?? r.id}</td>
                    <td className="px-3 py-2 align-top whitespace-nowrap">
                      <p className="text-gray-500">{fmtDate(r.order_date, lang)}</p>
                      <p className="flex items-baseline gap-1.5 text-xs text-gray-400">
                        <span title={tx('Vade tarihi', 'Due date')}><span className="sr-only">{tx('Vade tarihi', 'Due date')} </span>{fmtDate(r.due_date, lang)}</span>
                        <span className="text-muted" aria-hidden="true">|</span>
                        <span title={tx('Tamamlanma tarihi', 'Completion date')} className={r.done ? 'text-muted' : undefined}>
                          <span className="sr-only">{tx('Tamamlanma tarihi', 'Completion date')} </span>
                          {r.done && !r.completed_date ? '✓' : fmtDate(r.completed_date, lang)}
                        </span>
                      </p>
                    </td>
                    <td className="px-3 py-2 align-top">
                      <Link href={`/musteriler/${r.company_id}`} className="font-semibold hover:text-brand">{r.company}</Link>
                      {r.primary_contact && <p className="flex items-center gap-1.5 text-xs text-muted">
                        <UserRound size={12} className="shrink-0 text-brand" aria-hidden="true" />{r.primary_contact}
                      </p>}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <p className="font-semibold">{tn(r.service)}{r.project ? ` · ${r.project}` : ''}</p>
                      {r.notes && <p className="text-xs text-muted">{r.notes}</p>}
                    </td>
                    <td className="px-3 py-2 align-top">{r.responsible ?? '—'}</td>
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap">
                      <p className="font-semibold">{money(r.total, r.currency)}</p>
                      <p className="text-xs text-[#5b45a8]">{Number(r.tax_rate) > 0
                        ? tx('KDV:', 'VAT:') + ' ' + new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 2 }).format(Number(r.tax_rate) / 100) + ' · ' + money(r.tax, r.currency)
                        : '—'}</p>
                    </td>
                    {finance && <td className="px-3 py-2 text-right tabular whitespace-nowrap align-top">
                      {<>
                        <p className="text-[#2f80d8]">{Number(r.cost) ? money(r.cost, r.currency) : <span className="text-muted">—</span>}</p>
                        <p className={`text-xs ${profitColor(Number(r.subtotal) - Number(r.cost))}`}>{tx('Kâr:', 'Profit:')} {money(Number(r.subtotal) - Number(r.cost), r.currency)}</p>
                      </>}
                    </td>}
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap text-green-500">{money(r.paid, r.currency)}</td>
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold" style={{ color: Number(r.remaining) > 0.05 ? 'var(--c-orange)' : 'var(--muted)' }}>
                      {Number(r.remaining) > 0.05 ? money(r.remaining, r.currency) : '—'}
                    </td>
                    <td className="px-3 py-2">{statusBadge(r)}</td>
                    {finance && (
                      <td className="px-2 py-2 text-right whitespace-nowrap">
                        <button onClick={() => { setMessage(''); setEditing(r) }} aria-label={tx('Düzenle', 'Edit')} title={tx('Düzenle', 'Edit')}
                          className="p-1.5 rounded-lg hover:bg-brand-soft text-muted hover:text-brand"><Pencil size={15} /></button>
                        {me?.role === 'admin' && <button type="button" onClick={() => { setMessage(''); setDeleting(r) }}
                          aria-label={tx('Siparişi sil', 'Delete order')} title={tx('Siparişi sil', 'Delete order')}
                          className="p-1.5 rounded-lg text-muted hover:bg-red-50 hover:text-red-700"><Trash2 size={15} /></button>}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!loading && <Pager page={page} size={DEFAULT_PAGE_SIZE} total={count} onPage={p => { setLoading(true); setPage(p) }} />}
        </Card>

      </>}

      {editing && (
        <OrderForm order={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={text => { setEditing(null); setMessage(text); refresh() }} />
      )}
      {deleting && <OrderForm order={deleting} deleteOnly onClose={() => setDeleting(null)}
        onSaved={message => {
          setDeleting(null)
          setMessage(message)
          if (page > 0 && rows.length === 1) setPage(page - 1)
          refresh()
        }} />}
    </>
  )
}
