'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Search, Pencil, Trash2, ChevronRight, File, Check, FileMinus2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { TINT, money } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, Stat, THead, field, th } from '@/components/ui'
import { CustomerForm, type CompanyRow } from '@/components/CustomerForms'
import { DEFAULT_PAGE_SIZE, Pager } from '@/components/Pager'
import { SortTh, sortRows, useSort } from '@/components/SortTh'

type Row = {
  id: number; name: string; legal_name: string | null; sector: string | null; city: string | null; country: string | null
  active: boolean; contacts: string | null; active_subscriptions: number; open_try: number; overdue_try: number
  advance_try: number; open_by_currency: Record<string, number>; last_order: string | null; has_records: boolean
  source_id: number | null; source: string | null; hasBillingDetails: boolean
  order_count: number; payment_count: number; last_payment: string | null
}

type Filter = 'all' | 'debt' | 'overdue'
const FILTERS: [Filter, string, string][] = [
  ['all', 'Hepsi', 'All'], ['debt', 'Borcu olanlar', 'With balance'], ['overdue', 'Vadesi geçen', 'Overdue'],
]
type Col = 'id' | 'name' | 'sector' | 'subs' | 'orders' | 'last' | 'open' | 'overdue'
export default function CustomersPage() {
  const { lang, tx, tn } = useLang()
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const { sort, toggle } = useSort<Col>({ key: 'open', dir: 'desc' })
  const [page, setPage] = useState(0)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<CompanyRow | null>(null)
  const [deleting, setDeleting] = useState<Row | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    Promise.all([
      supabase.rpc('companies_overview'),
      supabase.from('companies').select('id, tax_number').not('tax_number', 'is', null),
    ]).then(([overview, billing]) => {
      if (!live) return
      const error = overview.error ?? billing.error
      setLoading(false)
      setError(error?.message ?? '')
      if (error) return

      const withBillingDetails = new Set((billing.data ?? []).filter(row => row.tax_number?.trim()).map(row => row.id))
      setRows((overview.data as Omit<Row, 'hasBillingDetails'>[]).map(row => ({
        ...row,
        hasBillingDetails: withBillingDetails.has(row.id),
      })))
    })
    return () => { live = false }
  }, [supabase, reload])

  const visible = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr')
    const has = (s: string | null) => (s ?? '').toLocaleLowerCase('tr').includes(needle)
    const list = rows
      .filter(r => !needle || has(r.name) || has(r.city) || has(r.contacts) || has(r.legal_name))
      .filter(r => filter === 'all' || (filter === 'debt' && r.open_try > 0) || (filter === 'overdue' && r.overdue_try > 0)
      )
    return sortRows(list, sort, (r, k) => ({
      id: r.id, name: r.name, sector: [r.sector, r.city].filter(Boolean).join(' · '), subs: r.active_subscriptions,
      orders: r.order_count, last: r.last_order, open: Number(r.open_try) || null, overdue: Number(r.overdue_try) || null
    })[k])
  }, [rows, q, filter, sort])

  const shown = visible.slice(page * DEFAULT_PAGE_SIZE, (page + 1) * DEFAULT_PAGE_SIZE)
  const total = visible.reduce((s, r) => s + Number(r.open_try), 0)
  const overdue = visible.reduce((s, r) => s + Number(r.overdue_try), 0)
  const changeFilter = (fn: () => void) => { fn(); setPage(0) }

  async function openEdit(id: number) {
    const { data } = await supabase.from('companies')
      .select('id, name, website, notes, since, active, sector_id, country_id, city_id, source_id, legal_name, tax_number, tax_office, address, e_invoice, e_archive')
      .eq('id', id).single()
    if (data) setEditing(data as CompanyRow)
  }

  async function remove(r: Row) {
    const { error } = await supabase.from('companies').delete().eq('id', r.id)
    setDeleting(null)
    if (error) return setError(error.message)
    setMessage(tx(`${r.name} silindi.`, `${r.name} was deleted.`))
    setReload(x => x + 1)
  }

  return (
    <>
      <PageHeader title={tx('Müşteriler', 'Customers')}
        subtitle={tx('Cari kartı açmak için müşteriye tıklayın. Tahsilat cari karttan girilir.', 'Click a customer to open their account card. Payments are entered there.')}>
        {finance && <Button onClick={() => setAdding(true)}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Müşteri ekle', 'Add customer')}</span></Button>}
      </PageHeader>
      {adding && <CustomerForm onClose={() => setAdding(false)} onSaved={id => router.push(`/musteriler/${id}`)} />}
      {editing && <CustomerForm company={editing} onClose={() => setEditing(null)}
        onSaved={(_, text) => { setEditing(null); setMessage(text); setReload(x => x + 1) }} />}
      {deleting && (
        <Modal title={tx('Müşteriyi sil', 'Delete customer')} onClose={() => setDeleting(null)} tint="color-mix(in srgb, #FEF2F2 var(--tm), transparent)"
          footer={<div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={() => setDeleting(null)}>{tx('Vazgeç', 'Cancel')}</Button>
            <Button variant="danger" onClick={() => remove(deleting)}>{tx('Evet, sil', 'Yes, delete')}</Button>
          </div>}>
          <p className="text-sm">{tx(`“${deleting.name}” silinsin mi? Bu geri alınamaz. Kişi bağlantıları da kalkar.`,
            `Delete “${deleting.name}”? This cannot be undone. Its contact links are removed too.`)}</p>
        </Modal>
      )}
      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-3">
        <Stat label={tx('Müşteri', 'Customers')} value={visible.length} hint={tx(`${visible.filter(r => r.active).length} aktif`, `${visible.filter(r => r.active).length} active`)} tint={TINT.customers} />
        <Stat label={tx('Aktif aboneli müşteri', 'With active subscriptions')} value={visible.filter(r => r.active_subscriptions > 0).length} />
        <Stat label={tx('Borçlu müşteri', 'Customers with balance')} value={visible.filter(r => Number(r.open_try) > 0.05).length} hint={money(total)} tone="orange" />
        <Stat label={tx('Vadesi geçen', 'Overdue')} value={money(overdue, 'TRY', false)} hint={tx(`${visible.filter(r => Number(r.overdue_try) > 0.05).length} müşteri`, `${visible.filter(r => Number(r.overdue_try) > 0.05).length} customers`)} tone="red" />
        <Stat label={tx('Fatura bilgisi olan müşteri', 'Customers with billing details')} value={visible.filter(row => row.hasBillingDetails).length} />
      </div>

      <div className="bg-white rounded-2xl px-4 py-3 mb-3 flex flex-wrap items-center gap-3 border border-line">
        <div className="relative flex-1 min-w-52">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" autoComplete="off" value={q} onChange={e => changeFilter(() => setQ(e.target.value))} placeholder={tx('Müşteri, kişi, unvan veya şehir ara', 'Search customer, person, legal name or city')} className={`${field} w-full pl-9`} />
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map(([k, tr, en]) => (
            <button key={k} onClick={() => changeFilter(() => setFilter(k))} className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={filter === k ? { background: 'var(--brand)', color: 'var(--on-brand)' } : { background: 'color-mix(in srgb, #F7F6FB var(--tm), transparent)', color: 'color-mix(in srgb, #4A4A4A var(--im), #fff)' }}>
              {tx(tr, en)}
            </button>
          ))}
        </div>
      </div>

      <Card className="overflow-x-auto">
        {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : visible.length === 0 ? <Empty>{tx('Bu filtrede müşteri yok.', 'No customers match this filter.')}</Empty> : (
          <>
            <table className="w-full text-sm min-w-[820px]">
              <THead tint={TINT.customers}>
                <SortTh k="id" sort={sort} onSort={k => changeFilter(() => toggle(k))}>{tx('ID', 'ID')}</SortTh>
                <SortTh k="name" sort={sort} onSort={k => changeFilter(() => toggle(k, 'asc'))}>{tx('Müşteri', 'Customer')}</SortTh>
                <SortTh k="sector" sort={sort} onSort={k => changeFilter(() => toggle(k, 'asc'))}>{tx('Sektör / şehir', 'Sector / city')}</SortTh>
                <SortTh k="subs" sort={sort} onSort={k => changeFilter(() => toggle(k))} align="center">{tx('Abonelik', 'Subscriptions')}</SortTh>
                <SortTh k="orders" sort={sort} onSort={k => changeFilter(() => toggle(k))} align="center">{tx('Sipariş / tahsilat', 'Orders / payments')}</SortTh>
                <SortTh k="last" sort={sort} onSort={k => changeFilter(() => toggle(k))}>{tx('Son sipariş', 'Last order')}</SortTh>
                <SortTh k="open" sort={sort} onSort={k => changeFilter(() => toggle(k))} align="right">{tx('Açık borç', 'Open balance')}</SortTh>
                <SortTh k="overdue" sort={sort} onSort={k => changeFilter(() => toggle(k))} align="right">{tx('Vadesi geçen', 'Overdue')}</SortTh>
                <th className={th} />
              </THead>
              <tbody>
                {shown.map(r => {
                  const curs = Object.entries(r.open_by_currency ?? {})
                  return (
                    <tr key={r.id} onClick={() => router.push(`/musteriler/${r.id}`)}
                      className="group border-t border-hairline cursor-pointer transition-colors hover:bg-brand-soft">
                      <td className="px-3 py-2.5 text-xs tabular text-muted whitespace-nowrap">#{r.id}</td>
                      <td className="px-3 py-2.5">
                        <p className={`font-semibold group-hover:text-brand ${r.active ? '' : 'text-muted'}`}>
                          {r.name}
                          {!r.active && <span className="ml-2"><Badge>{tx('pasif', 'inactive')}</Badge></span>}
                          {Number(r.advance_try) > 0.05 && <span className="ml-2"><Badge tone="green">{tx('avans', 'advance')} {money(r.advance_try, 'TRY', false)}</Badge></span>}
                        </p>
                        <p className="text-xs text-muted truncate max-w-md">{r.contacts ?? tx('Kişi eklenmemiş', 'No contacts')}</p>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted"><p>{[tn(r.sector), r.city].filter(Boolean).join(' · ') || '—'}</p>{r.source && <p className="text-[11px]">{r.source}</p>}</td>
                      <td className="px-3 py-2.5 text-center">{r.active_subscriptions > 0 ? <Badge tone="blue">{r.active_subscriptions}</Badge> : <span className="text-muted">—</span>}</td>
                      <td className="px-3 py-2.5 text-center text-xs tabular whitespace-nowrap" title={r.last_payment ? tx(`Son tahsilat ${fmtDate(r.last_payment, lang)}`, `Last payment ${fmtDate(r.last_payment, lang)}`) : undefined}>{r.order_count} / {r.payment_count}</td>
                      <td className="px-3 py-2.5 text-xs whitespace-nowrap">{fmtDate(r.last_order, lang)}</td>
                      <td className="px-3 py-2.5 text-right tabular whitespace-nowrap font-semibold" style={{ color: Number(r.open_try) > 0 ? 'var(--c-orange)' : 'var(--muted)' }}>
                        {curs.length > 1 || (curs.length === 1 && curs[0][0] !== 'TRY')
                          ? curs.map(([c, v]) => <div key={c}>{money(v, c)}</div>)
                          : Number(r.open_try) > 0 ? money(r.open_try) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular whitespace-nowrap" style={{ color: Number(r.overdue_try) > 0 ? 'var(--c-red)' : 'var(--muted)' }}>
                        {Number(r.overdue_try) > 0 ? money(r.overdue_try) : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-0.5">
                          {r.hasBillingDetails
                            ? <span className="relative inline-flex size-[25px] shrink-0 items-center justify-center text-green-500"
                              role="img" aria-label={tx('Fatura bilgisi mevcut', 'Billing details on file')} title={tx('Fatura bilgisi mevcut', 'Billing details on file')}>
                              <File size={19} fill="currentColor" aria-hidden="true" />
                              <Check size={9} strokeWidth={3} aria-hidden="true" className="absolute top-[10px] text-white" />
                            </span>
                            : <span className="inline-flex items-center justify-center p-1.5" title={tx('Fatura bilgisi eksik', 'Billing details missing')}><FileMinus2 size={15} color="color-mix(in srgb, #9CA3AF var(--im), #fff)" /></span>}
                          {finance && (
                            <button onClick={() => openEdit(r.id)} title={tx('Düzenle', 'Edit')} aria-label={tx('Düzenle', 'Edit')}
                              className="p-1.5 rounded-lg text-muted hover:text-brand hover:bg-white"><Pencil size={15} /></button>
                          )}
                          {me?.role === 'admin' && (
                            <button onClick={() => { setMessage(''); setDeleting(r) }} disabled={r.has_records}
                              title={r.has_records ? tx('Siparişi, tahsilatı ya da aboneliği olan müşteri silinemez; pasif yapın.', 'A customer with orders, payments or subscriptions cannot be deleted; make it inactive.') : tx('Sil', 'Delete')}
                              aria-label={tx('Sil', 'Delete')}
                              className="p-1.5 rounded-lg text-muted hover:text-red-500 hover:bg-white disabled:opacity-30 disabled:hover:text-muted disabled:cursor-not-allowed"><Trash2 size={15} /></button>
                          )}
                          <ChevronRight size={15} className="shrink-0 text-muted group-hover:text-brand" />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-line font-semibold text-sm">
                  <td className="px-3 py-2.5" colSpan={6}>{visible.length} {tx('müşteri', 'customers')}</td>
                  <td className="px-3 py-2.5 text-right tabular">{money(total)}</td>
                  <td className="px-3 py-2.5 text-right tabular text-red-500">{money(overdue)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
            <Pager page={page} size={DEFAULT_PAGE_SIZE} total={visible.length} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  )
}
