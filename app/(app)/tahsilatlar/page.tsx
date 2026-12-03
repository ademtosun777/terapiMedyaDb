'use client'

import Link from 'next/link'
import { Pencil, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { DateRangeFilter, defaultRange, rangeDates } from '@/components/DateRange'
import { Pager } from '@/components/Pager'
import { PaymentEdit } from '@/components/PaymentEdit'
import { SortTh, useSort } from '@/components/SortTh'
import { Badge, Card, Empty, Notice, PageHeader, THead, field, th } from '@/components/ui'
import { TINT, money } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { canFinance, useMe } from '@/lib/me'
import { createClient } from '@/lib/supabase/client'

const PAGE_SIZE = 100
const columns = {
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
  const [message, setMessage] = useState('')
  const [customers, setCustomers] = useState<{ id: number; name: string }[]>([])

  const query = useMemo(() => {
    let request = supabase.from('payments')
      .select('id, company_id, payment_date, amount, currency, notes, is_legacy, company:companies(name), account:accounts(name)', { count: 'exact' })
    const { from, to } = rangeDates(range)
    if (from) request = request.gte('payment_date', from)
    if (to) request = request.lte('payment_date', to)
    if (customer) request = request.eq('company_id', Number(customer))
    if (search) request = request.ilike('notes', '%' + search + '%')
    return request.order(columns[sort.key], { ascending: sort.dir === 'asc', nullsFirst: false })
      .order('id', { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
  }, [supabase, range, customer, search, sort, page])

  type Result = Awaited<typeof query>
  const [response, setResponse] = useState<{ query: typeof query; revision: number; result: Result } | null>(null)
  const result = response?.query === query && response.revision === revision ? response.result : null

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
      const lastPage = Math.max(0, Math.ceil((result.count ?? 0) / PAGE_SIZE) - 1)
      if (!result.error && page > lastPage) setPage(lastPage)
      else setResponse({ query, revision, result })
    })
    return () => { active = false }
  }, [query, page, revision])

  const changeSort: typeof toggle = (key, direction) => {
    setPage(0)
    toggle(key, direction)
  }

  return (
    <>
      <PageHeader title={tx('Tahsilatlar', 'Payments')} />
      <div className="mb-3">
        <DateRangeFilter value={range} onChange={value => { setRange(value); setPage(0) }} />
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <select className={field} value={customer} onChange={e => { setCustomer(e.target.value); setPage(0) }}
          aria-label={tx('Müşteri', 'Customer')}>
          <option value="">{tx('Tüm müşteriler', 'All customers')}</option>
          {customers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <input type="search" className={field} value={note} onChange={e => setNote(e.target.value)}
          aria-label={tx('Notlarda ara', 'Search notes')} placeholder={tx('Notlarda ara', 'Search notes')} />
      </div>
      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {result?.error && <div className="mb-3"><Notice tone="red">{result.error.message}</Notice></div>}
      <Card className="overflow-x-auto">
        {!result ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty>
          : !result.data?.length ? <Empty>{tx('Tahsilat bulunamadı.', 'No payments found.')}</Empty>
            : <table className="w-full min-w-[650px] text-sm">
              <THead tint={TINT.payments}>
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
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDate(row.payment_date, lang)}</td>
                    <td className="px-3 py-2">
                      <Link className="font-semibold hover:text-brand" href={`/musteriler/${row.company_id}`}>
                        {(row.company as unknown as { name: string } | null)?.name ?? '—'}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-xs">{(row.account as unknown as { name: string } | null)?.name ?? '—'}</td>
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold">{money(row.amount, row.currency)}</td>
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
      {result && <Pager page={page} size={PAGE_SIZE} total={result.count ?? 0} onPage={setPage} />}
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
