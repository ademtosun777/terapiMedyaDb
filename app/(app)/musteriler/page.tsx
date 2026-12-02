'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Search, Pencil, Trash2, ChevronRight, FileCheck2, FileMinus2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { TINT, money } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, Stat, THead, field, th } from '@/components/ui'
import { CustomerForm, type CompanyRow } from '@/components/CustomerForms'
import { Pager } from '@/components/Pager'

type Row = {
  id: number; name: string; legal_name: string | null; sector: string | null; city: string | null; country: string | null
  active: boolean; contacts: string | null; active_subscriptions: number; open_try: number; overdue_try: number
  advance_try: number; open_by_currency: Record<string, number>; last_order: string | null; has_records: boolean
  source_id: number | null; source: string | null; invoice_type: 'faturali' | 'tevkifatli' | 'faturasiz' | null
  order_count: number; payment_count: number; last_payment: string | null
}

type Filter = 'all' | 'debt' | 'overdue' | 'active' | 'inactive'
const FILTERS: [Filter, string, string][] = [
  ['all', 'Hepsi', 'All'], ['debt', 'Borcu olanlar', 'With balance'], ['overdue', 'Vadesi geçen', 'Overdue'],
  ['active', 'Aktif abonelikli', 'Active subscriptions'], ['inactive', 'Pasif', 'Inactive'],
]
type Sort = 'name' | 'open' | 'last'
const PAGE = 100
// Faturalı / faturasız by the customer's latest order.
const isInvoiced = (r: Row) => r.invoice_type === 'faturali' || r.invoice_type === 'tevkifatli'

export default function CustomersPage() {
  const { lang, tx } = useLang()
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
  const [sort, setSort] = useState<Sort>('open')
  const [page, setPage] = useState(0)
  const [source, setSource] = useState('')
  const [invoiced, setInvoiced] = useState<'' | 'yes' | 'no'>('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<CompanyRow | null>(null)
  const [deleting, setDeleting] = useState<Row | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    supabase.rpc('companies_overview').then(({ data, error }) => {
      setLoading(false)
      if (error) setError(error.message)
      else setRows(data as Row[])
    })
  }, [supabase, reload])

  const visible = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr')
    const has = (s: string | null) => (s ?? '').toLocaleLowerCase('tr').includes(needle)
    return rows
      .filter(r => !needle || has(r.name) || has(r.city) || has(r.contacts) || has(r.legal_name))
      .filter(r => filter === 'all' || (filter === 'debt' && r.open_try > 0) || (filter === 'overdue' && r.overdue_try > 0)
        || (filter === 'active' && r.active_subscriptions > 0) || (filter === 'inactive' && !r.active))
      .filter(r => !source || r.source === source)
      .filter(r => !invoiced || (invoiced === 'yes') === isInvoiced(r))
      .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'tr')
        : sort === 'open' ? Number(b.open_try) - Number(a.open_try) || a.name.localeCompare(b.name, 'tr')
        : (b.last_order ?? '').localeCompare(a.last_order ?? ''))
  }, [rows, q, filter, sort, source, invoiced])
  const sources = [...new Set(rows.map(r => r.source).filter(Boolean))] as string[]

  const shown = visible.slice(page * PAGE, (page + 1) * PAGE)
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
        <Modal title={tx('Müşteriyi sil', 'Delete customer')} onClose={() => setDeleting(null)} tint="#FEF2F2"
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
        <Stat label={tx('Faturalı müşteri', 'Invoiced customers')} value={visible.filter(isInvoiced).length} hint={tx('son siparişine göre', 'by their latest order')} />
      </div>

      <div className="bg-white rounded-2xl px-4 py-3 mb-3 flex flex-wrap items-center gap-3 border border-line">
        <div className="relative flex-1 min-w-52">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={e => changeFilter(() => setQ(e.target.value))} placeholder={tx('Müşteri, kişi, unvan veya şehir ara', 'Search customer, person, legal name or city')} className={`${field} w-full pl-9`} />
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map(([k, tr, en]) => (
            <button key={k} onClick={() => changeFilter(() => setFilter(k))} className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={filter === k ? { background: '#E8673A', color: '#fff' } : { background: '#F7F6FB', color: '#4A4A4A' }}>
              {tx(tr, en)}
            </button>
          ))}
        </div>
        <select value={source} onChange={e => changeFilter(() => setSource(e.target.value))} className={field} aria-label={tx('Kaynak', 'Source')}>
          <option value="">{tx('Tüm kaynaklar', 'All sources')}</option>{sources.map(x => <option key={x}>{x}</option>)}
        </select>
        <select value={invoiced} onChange={e => changeFilter(() => setInvoiced(e.target.value as '' | 'yes' | 'no'))} className={field} aria-label={tx('Fatura', 'Invoice')}>
          <option value="">{tx('Faturalı + faturasız', 'Invoiced + not')}</option><option value="yes">{tx('Faturalı', 'Invoiced')}</option><option value="no">{tx('Faturasız', 'Not invoiced')}</option>
        </select>
        <select value={sort} onChange={e => changeFilter(() => setSort(e.target.value as Sort))} className={field} aria-label={tx('Sıralama', 'Sort')}>
          <option value="open">{tx('Borca göre', 'By balance')}</option>
          <option value="name">{tx('Ada göre', 'By name')}</option>
          <option value="last">{tx('Son siparişe göre', 'By last order')}</option>
        </select>
      </div>

      <Card className="overflow-x-auto">
        {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : visible.length === 0 ? <Empty>{tx('Bu filtrede müşteri yok.', 'No customers match this filter.')}</Empty> : (
          <>
            <table className="w-full text-sm min-w-[820px]">
              <THead tint={TINT.customers}>
                <th className={th}>{tx('Müşteri', 'Customer')}</th>
                <th className={th}>{tx('Sektör / şehir', 'Sector / city')}</th>
                <th className={`${th} text-center`}>{tx('Abonelik', 'Subscriptions')}</th>
                <th className={`${th} text-center`}>{tx('Sipariş / tahsilat', 'Orders / payments')}</th>
                <th className={th}>{tx('Son sipariş', 'Last order')}</th>
                <th className={`${th} text-right`}>{tx('Açık borç', 'Open balance')}</th>
                <th className={`${th} text-right`}>{tx('Vadesi geçen', 'Overdue')}</th>
                <th className={`${th} text-center`}>{tx('Fatura', 'Invoice')}</th>
                <th className={th} />
              </THead>
              <tbody>
                {shown.map(r => {
                  const curs = Object.entries(r.open_by_currency ?? {})
                  return (
                    <tr key={r.id} onClick={() => router.push(`/musteriler/${r.id}`)}
                      className="group border-t border-hairline cursor-pointer transition-colors hover:bg-brand-soft">
                      <td className="px-3 py-2.5">
                        <p className={`font-semibold group-hover:text-brand ${r.active ? '' : 'text-muted'}`}>
                          {r.name}
                          {!r.active && <span className="ml-2"><Badge>{tx('pasif', 'inactive')}</Badge></span>}
                          {Number(r.advance_try) > 0.05 && <span className="ml-2"><Badge tone="green">{tx('avans', 'advance')} {money(r.advance_try, 'TRY', false)}</Badge></span>}
                        </p>
                        <p className="text-xs text-muted truncate max-w-md">{r.contacts ?? tx('Kişi eklenmemiş', 'No contacts')}</p>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted"><p>{[r.sector, r.city].filter(Boolean).join(' · ') || '—'}</p>{r.source && <p className="text-[11px]">{r.source}</p>}</td>
                      <td className="px-3 py-2.5 text-center">{r.active_subscriptions > 0 ? <Badge tone="blue">{r.active_subscriptions}</Badge> : <span className="text-muted">—</span>}</td>
                      <td className="px-3 py-2.5 text-center text-xs tabular whitespace-nowrap" title={r.last_payment ? tx(`Son tahsilat ${fmtDate(r.last_payment, lang)}`, `Last payment ${fmtDate(r.last_payment, lang)}`) : undefined}>{r.order_count} / {r.payment_count}</td>
                      <td className="px-3 py-2.5 text-xs whitespace-nowrap">{fmtDate(r.last_order, lang)}</td>
                      <td className="px-3 py-2.5 text-right tabular whitespace-nowrap font-semibold" style={{ color: Number(r.open_try) > 0 ? '#C2410C' : '#9CA3AF' }}>
                        {curs.length > 1 || (curs.length === 1 && curs[0][0] !== 'TRY')
                          ? curs.map(([c, v]) => <div key={c}>{money(v, c)}</div>)
                          : Number(r.open_try) > 0 ? money(r.open_try) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular whitespace-nowrap" style={{ color: Number(r.overdue_try) > 0 ? '#EF4444' : '#9CA3AF' }}>
                        {Number(r.overdue_try) > 0 ? money(r.overdue_try) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {r.invoice_type && (isInvoiced(r)
                          ? <span title={r.invoice_type === 'tevkifatli' ? tx('Faturalı (tevkifatlı)', 'Invoiced (withholding)') : tx('Faturalı', 'Invoiced')}><FileCheck2 size={17} color="#16A34A" className="inline" /></span>
                          : <span title={tx('Faturasız', 'Not invoiced')}><FileMinus2 size={17} color="#9CA3AF" className="inline" /></span>)}
                      </td>
                      <td className="px-2 py-2.5 text-right whitespace-nowrap" onClick={e => e.stopPropagation()}>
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
                        <ChevronRight size={15} className="inline ml-1 text-muted group-hover:text-brand" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-line font-semibold text-sm">
                  <td className="px-3 py-2.5" colSpan={5}>{visible.length} {tx('müşteri', 'customers')}</td>
                  <td className="px-3 py-2.5 text-right tabular">{money(total)}</td>
                  <td className="px-3 py-2.5 text-right tabular text-red-500">{money(overdue)}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
            <Pager page={page} size={PAGE} total={visible.length} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  )
}
