'use client'

import Link from 'next/link'
import { Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { DateRangeFilter, defaultRange, rangeDates } from '@/components/DateRange'
import { DEFAULT_PAGE_SIZE, Pager } from '@/components/Pager'
import { CompanyPicker } from '@/components/OrderForm'
import { PaymentEdit } from '@/components/PaymentEdit'
import { PaymentForm, type PaymentBalance } from '@/components/PaymentForm'
import { SortTh, useSort } from '@/components/SortTh'
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, SummaryStrip, THead, field, th } from '@/components/ui'
import { TINT, money } from '@/lib/format'
import { fmtDate, locale, useLang } from '@/lib/i18n'
import { canFinance, useMe } from '@/lib/me'
import { createClient } from '@/lib/supabase/client'

const columns = {
  id: 'legacy_id',
  date: 'payment_date',
  customer: 'company(name)',
  account: 'account(name)',
  amount: 'amount',
  note: 'notes',
}

export default function PaymentsPage() {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const { lang, tx } = useLang()
  const { sort, toggle } = useSort<keyof typeof columns>({ key: 'date', dir: 'desc' })
  const [range, setRange] = useState(defaultRange)
  const [customer, setCustomer] = useState('')
  const [note, setNote] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [editing, setEditing] = useState<number | null>(null)
  const [deleting, setDeleting] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [payer, setPayer] = useState('')
  const [payerBalances, setPayerBalances] = useState<{ id: string; rows: PaymentBalance[] | null; error: string } | null>(null)
  const [summary, setSummary] = useState<{ key: string; rows: { currency: string; amount: number }[]; error: string } | null>(null)
  const [message, setMessage] = useState('')
  const [customers, setCustomers] = useState<{ id: number; name: string }[]>([])
  const { from, to } = rangeDates(range)
  const summaryKey = JSON.stringify([from, to, customer, search, revision])
  const totals = summary?.key === summaryKey ? summary : null

  const query = useMemo(() => {
    let request = supabase.from('payments')
      .select('id, legacy_id, company_id, payment_date, amount, currency, notes, is_legacy, company:companies(name), account:accounts(name)', { count: 'exact' })
    if (from) request = request.gte('payment_date', from)
    if (to) request = request.lte('payment_date', to)
    if (customer) request = request.eq('company_id', Number(customer))
    if (search) {
      const term = search.trim().replace(/^#/, '').replace(/[,()*]/g, ' ')
      request = /^d+$/.test(term) ? request.or(`legacy_id.eq.${term},notes.ilike.*${term}*`) : request.ilike('notes', `%${term}%`)
    }
    return request.order(columns[sort.key], { ascending: sort.dir === 'asc', nullsFirst: false })
      .order('id', { ascending: false })
      .range(page * DEFAULT_PAGE_SIZE, (page + 1) * DEFAULT_PAGE_SIZE - 1)
  }, [supabase, from, to, customer, search, sort, page])

  type Result = Awaited<typeof query>
  const [response, setResponse] = useState<{ query: typeof query; revision: number; result: Result } | null>(null)
  const result = response?.query === query && response.revision === revision ? response.result : null

  useEffect(() => {
    let active = true
    supabase.rpc('payments_totals', { p_from: from, p_to: to, p_company: customer ? Number(customer) : null, p_notes: search || null })
      .then(({ data, error }) => {
        if (active) setSummary({ key: summaryKey, rows: data ?? [], error: error?.message ?? '' })
      })
    return () => { active = false }
  }, [supabase, from, to, customer, search, summaryKey])

  useEffect(() => {
    if (!adding || !payer) return
    let active = true
    supabase.from('company_balances').select('currency,remaining').eq('company_id', Number(payer)).order('currency')
      .then(({ data, error }) => {
        if (active) setPayerBalances({ id: payer, rows: data, error: error?.message ?? '' })
      })
    return () => { active = false }
  }, [supabase, payer, adding])

  useEffect(() => {
    let active = true
    supabase.from('companies').select('id, name').order('name').then(({ data }) => {
      if (active) setCustomers(data ?? [])
    })
    return () => { active = false }
  }, [supabase])

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(note.trim())
      setPage(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [note])

  useEffect(() => {
    let active = true
    query.then(result => {
      if (!active) return
      const lastPage = Math.max(0, Math.ceil((result.count ?? 0) / DEFAULT_PAGE_SIZE) - 1)
      if (!result.error && page > lastPage) setPage(lastPage)
      else setResponse({ query, revision, result })
    })
    return () => { active = false }
  }, [query, page, revision])

  const changeSort: typeof toggle = (key, direction) => {
    setPage(0)
    toggle(key, direction)
  }
  const selectedBalances = payerBalances?.id === payer ? payerBalances : null
  const filtering = range.kind !== 'all' || Boolean(customer || note)

  return (
    <>
      <PageHeader title={tx('Tahsilatlar', 'Payments')} subtitle={tx('Müşterilerden gelen tüm ödemeler. Yeni tahsilat cari karttan da girilebilir.', 'All payments received from customers. New payments can also be entered from the account card.')}
        filter={<DateRangeFilter value={range} onChange={value => { setRange(value); setPage(0) }} />}>
        {finance && <Button onClick={() => { setMessage(''); setPayer(customer); setPayerBalances(null); setAdding(true) }}>
          <span className="inline-flex items-center gap-1.5"><Plus size={15} />{tx('Tahsilat Ekle', 'Add Payment')}</span>
        </Button>}
      </PageHeader>
      <SummaryStrip tint={TINT.payments} title={tx('Toplam Tahsilatlar', 'Total Collections')}
        primary={{ label: tx('Tahsilat sayısı', 'Payment count'), value: result?.count?.toLocaleString(locale(lang)) ?? '—', hint: tx('Seçili filtreye göre', 'Based on current filters') }}
        items={(totals?.rows ?? []).map(row => ({ label: row.currency, value: money(row.amount, row.currency, false), tone: 'green' }))}
        empty={totals ? '—' : tx('Yükleniyor…', 'Loading…')} />
      <Card className="mb-3 flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-44 flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" autoComplete="off" className={field + ' w-full pl-9'} value={note} onChange={e => setNote(e.target.value)}
            aria-label={tx('Ara: ID veya not…', 'Search: ID or note…')} placeholder={tx('Ara: ID veya not…', 'Search: ID or note…')} />
        </div>
        <div className="w-60">
          <CompanyPicker options={customers} value={customer ? Number(customer) : null}
            onChange={id => { setCustomer(id ? String(id) : ''); setPage(0) }}
            placeholder={tx('Tüm müşteriler (yazıp arayın)', 'All customers (type to search)')} />
        </div>
        {filtering && <Button variant="ghost" onClick={() => { setRange(defaultRange()); setCustomer(''); setNote(''); setSearch(''); setPage(0) }}>
          {tx('Temizle', 'Clear')}
        </Button>}
      </Card>
      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {result?.error && <div className="mb-3"><Notice tone="red">{result.error.message}</Notice></div>}
      {totals?.error && <div className="mb-3"><Notice tone="red">{tx('Tahsilat özeti yüklenemedi.', 'Payment totals could not be loaded.')}</Notice></div>}
      <Card className="overflow-x-auto">
        {!result ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty>
          : !result.data?.length ? <Empty>{tx('Tahsilat bulunamadı.', 'No payments found.')}</Empty>
            : <table className="w-full min-w-[650px] text-sm">
              <THead tint={TINT.payments}>
                <SortTh k="id" sort={sort} onSort={changeSort}>{tx('ID', 'ID')}</SortTh>
                <SortTh k="date" sort={sort} onSort={changeSort}>{tx('Tarih', 'Date')}</SortTh>
                <SortTh k="customer" sort={sort} onSort={changeSort} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
                <SortTh k="account" sort={sort} onSort={changeSort} firstDir="asc">{tx('Hesap', 'Account')}</SortTh>
                <SortTh k="amount" sort={sort} onSort={changeSort} align="right">{tx('Tutar', 'Amount')}</SortTh>
                <SortTh k="note" sort={sort} onSort={changeSort} firstDir="asc">{tx('Not', 'Note')}</SortTh>
                {finance && <th className={th}><span className="sr-only">{tx('İşlemler', 'Actions')}</span></th>}
              </THead>
              <tbody>
                {result.data.map(row => (
                  <tr key={row.id} className="border-t border-hairline">
                    <td className="px-3 py-2 text-xs tabular text-muted whitespace-nowrap">#{row.legacy_id}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDate(row.payment_date, lang)}</td>
                    <td className="px-3 py-2">
                      <Link className="font-semibold hover:text-brand" href={`/musteriler/${row.company_id}`}>
                        {(row.company as unknown as { name: string } | null)?.name ?? '—'}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-xs">{(row.account as unknown as { name: string } | null)?.name ?? '—'}</td>
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold text-green-700">{money(row.amount, row.currency, false)}</td>
                    <td className="px-3 py-2 text-xs text-muted">{row.notes} {row.is_legacy && <Badge>{tx('Eski kayıt', 'Legacy')}</Badge>}</td>
                    {finance && <td className="px-2 py-2 text-right whitespace-nowrap">
                      <button type="button" onClick={() => setEditing(row.id)} className="p-1.5 rounded-lg text-muted hover:text-brand"
                        aria-label={tx('Tahsilatı düzenle', 'Edit payment')}><Pencil size={15} /></button>
                      <button type="button" disabled={row.is_legacy} onClick={() => setDeleting(row.id)}
                        className="p-1.5 rounded-lg text-muted enabled:hover:bg-red-50 enabled:hover:text-red-700 disabled:opacity-35"
                        aria-label={tx('Tahsilatı sil', 'Delete payment')} title={row.is_legacy ? tx('Eski tahsilat silinemez', 'Legacy payment cannot be deleted') : tx('Tahsilatı sil', 'Delete payment')}><Trash2 size={15} /></button>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>}
      </Card>
      {result && <Pager page={page} size={DEFAULT_PAGE_SIZE} total={result.count ?? 0} onPage={setPage} />}
      {adding && finance && <Modal title={tx('Tahsilat Ekle', 'Add Payment')} tint={TINT.payments} onClose={() => setAdding(false)}>
        <label className="grid gap-1 text-xs font-semibold">{tx('Müşteri', 'Customer')}
          <CompanyPicker options={customers} value={payer ? Number(payer) : null}
            onChange={id => { setPayerBalances(null); setPayer(id ? String(id) : '') }}
            placeholder={tx('Müşteri seçin (yazıp arayın)', 'Choose a customer (type to search)')} />
        </label>
        {payer && !selectedBalances && <Empty>{tx('Bakiye yükleniyor…', 'Loading balance…')}</Empty>}
        {selectedBalances?.error && <Notice tone="red">{selectedBalances.error}</Notice>}
        {selectedBalances?.rows && <PaymentForm key={payer} tx={tx} companyId={Number(payer)} balances={selectedBalances.rows} embedded
          onCancel={() => setAdding(false)} onSaved={text => { setAdding(false); setMessage(text); setPage(0); setRevision(value => value + 1) }} />}
      </Modal>}
      {editing !== null && finance && <PaymentEdit id={editing} canDelete onClose={() => setEditing(null)} onSaved={text => {
        setEditing(null)
        setMessage(text)
        setRevision(value => value + 1)
      }} />}
      {deleting !== null && finance && <PaymentEdit id={deleting} canDelete deleteOnly onClose={() => setDeleting(null)} onSaved={text => {
        setDeleting(null)
        setMessage(text)
        if (page > 0 && result?.data?.length === 1) setPage(page - 1)
        setRevision(value => value + 1)
      }} />}
    </>
  )
}
