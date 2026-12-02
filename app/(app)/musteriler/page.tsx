'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus } from 'lucide-react'
import { canFinance, useMe } from '@/lib/me'
import { CustomerForm } from '@/components/CustomerForms'
import { Search } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { TINT, money } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { Badge, Button, Card, Empty, Notice, PageHeader, THead, field, th } from '@/components/ui'

type Row = {
  id: number; name: string; sector: string | null; city: string | null; country: string | null; active: boolean
  active_subscriptions: number; open_try: number; overdue_try: number; advance_try: number
  open_by_currency: Record<string, number>; last_order: string | null
}

type Filter = 'all' | 'debt' | 'overdue' | 'active'
const FILTERS: [Filter, string, string][] = [
  ['all', 'Hepsi', 'All'], ['debt', 'Borcu olanlar', 'With balance'], ['overdue', 'Vadesi geçen', 'Overdue'], ['active', 'Aktif abonelikli', 'Active subscriptions'],
]
type Sort = 'name' | 'open' | 'last'

export default function CustomersPage() {
  const { lang, tx } = useLang()
  const { me } = useMe()
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('open')

  useEffect(() => {
    createClient().rpc('companies_overview').then(({ data, error }) => {
      setLoading(false)
      if (error) setError(error.message)
      else setRows(data as Row[])
    })
  }, [])

  const visible = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr')
    return rows
      .filter(r => !needle || r.name.toLocaleLowerCase('tr').includes(needle) || (r.city ?? '').toLocaleLowerCase('tr').includes(needle))
      .filter(r => filter === 'all' || (filter === 'debt' && r.open_try > 0) || (filter === 'overdue' && r.overdue_try > 0)
        || (filter === 'active' && r.active_subscriptions > 0))
      .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'tr')
        : sort === 'open' ? Number(b.open_try) - Number(a.open_try) || a.name.localeCompare(b.name, 'tr')
        : (b.last_order ?? '').localeCompare(a.last_order ?? ''))
  }, [rows, q, filter, sort])

  const total = visible.reduce((s, r) => s + Number(r.open_try), 0)
  const overdue = visible.reduce((s, r) => s + Number(r.overdue_try), 0)

  return (
    <>
      <PageHeader title={tx('Müşteriler', 'Customers')} subtitle={tx('Cari kartı açmak için müşteriye tıklayın. Tahsilat cari karttan girilir.', 'Click a customer to open their account card. Payments are entered there.')}>
        {canFinance(me?.role) && <Button onClick={() => setAdding(true)}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Müşteri ekle', 'Add customer')}</span></Button>}
      </PageHeader>
      {adding && <CustomerForm onClose={() => setAdding(false)} onSaved={id => router.push(`/musteriler/${id}`)} />}
      {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}

      <div className="bg-white rounded-2xl px-4 py-3 mb-3 flex flex-wrap items-center gap-3 border border-line">
        <div className="relative flex-1 min-w-52">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={tx('Müşteri veya şehir ara', 'Search customer or city')} className={`${field} w-full pl-9`} />
        </div>
        <div className="flex flex-wrap gap-1">
          {FILTERS.map(([k, tr, en]) => (
            <button key={k} onClick={() => setFilter(k)} className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={filter === k ? { background: '#E8673A', color: '#fff' } : { background: '#F7F6FB', color: '#4A4A4A' }}>
              {tx(tr, en)}
            </button>
          ))}
        </div>
        <select value={sort} onChange={e => setSort(e.target.value as Sort)} className={field} aria-label={tx('Sıralama', 'Sort')}>
          <option value="open">{tx('Borca göre', 'By balance')}</option>
          <option value="name">{tx('Ada göre', 'By name')}</option>
          <option value="last">{tx('Son siparişe göre', 'By last order')}</option>
        </select>
      </div>

      <Card className="overflow-x-auto">
        {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : visible.length === 0 ? <Empty>{tx('Bu filtrede müşteri yok.', 'No customers match this filter.')}</Empty> : (
          <table className="w-full text-sm min-w-[760px]">
            <THead tint={TINT.customers}>
              <th className={th}>{tx('Müşteri', 'Customer')}</th>
              <th className={th}>{tx('Sektör / şehir', 'Sector / city')}</th>
              <th className={`${th} text-center`}>{tx('Abonelik', 'Subscriptions')}</th>
              <th className={th}>{tx('Son sipariş', 'Last order')}</th>
              <th className={`${th} text-right`}>{tx('Açık borç', 'Open balance')}</th>
              <th className={`${th} text-right`}>{tx('Vadesi geçen', 'Overdue')}</th>
            </THead>
            <tbody>
              {visible.map(r => {
                const curs = Object.entries(r.open_by_currency ?? {})
                return (
                  <tr key={r.id} className="border-t border-hairline hover:bg-bg">
                    <td className="px-3 py-2">
                      <Link href={`/musteriler/${r.id}`} className={`font-semibold hover:text-brand ${r.active ? '' : 'text-muted'}`}>{r.name}</Link>
                      {!r.active && <span className="ml-2"><Badge>{tx('pasif', 'inactive')}</Badge></span>}
                      {Number(r.advance_try) > 0.05 && <span className="ml-2"><Badge tone="green">{tx('avans', 'advance')} {money(r.advance_try, 'TRY', false)}</Badge></span>}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted">{[r.sector, r.city].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="px-3 py-2 text-center">{r.active_subscriptions > 0 ? <Badge tone="blue">{r.active_subscriptions}</Badge> : <span className="text-muted">—</span>}</td>
                    <td className="px-3 py-2 text-xs whitespace-nowrap">{fmtDate(r.last_order, lang)}</td>
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold" style={{ color: Number(r.open_try) > 0 ? '#C2410C' : '#9CA3AF' }}>
                      {curs.length > 1 || (curs.length === 1 && curs[0][0] !== 'TRY')
                        ? curs.map(([c, v]) => <div key={c}>{money(v, c)}</div>)
                        : Number(r.open_try) > 0 ? money(r.open_try) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right tabular whitespace-nowrap" style={{ color: Number(r.overdue_try) > 0 ? '#EF4444' : '#9CA3AF' }}>
                      {Number(r.overdue_try) > 0 ? money(r.overdue_try) : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-line font-semibold text-sm">
                <td className="px-3 py-2.5" colSpan={4}>{visible.length} {tx('müşteri', 'customers')}</td>
                <td className="px-3 py-2.5 text-right tabular">{money(total)}</td>
                <td className="px-3 py-2.5 text-right tabular text-red-500">{money(overdue)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </Card>
    </>
  )
}
