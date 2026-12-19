'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Search } from 'lucide-react'
import { FilterSelect } from '@/components/FilterSelect'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { Card, Empty, Notice, PageHeader, THead, field } from '@/components/ui'
import { money, TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'
import { receivableAmount, type Receivable, type ReceivableKind } from '@/lib/receivables'

export default function ReceivablesPage() {
  return <Suspense fallback={null}><Receivables /></Suspense>
}

function Receivables() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const params = useSearchParams()
  const kind: ReceivableKind = params.get('tur') === 'faturali' ? 'faturali' : 'elden'
  const { lang, tx } = useLang()
  const [rows, setRows] = useState<Receivable[] | null>(null)
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [error, setError] = useState('')
  const [entity, setEntity] = useState('')
  const [query, setQuery] = useState('')
  const { sort, toggle } = useSort<'company' | 'amount' | 'oldest_due'>({ key: 'amount', dir: 'desc' })

  useEffect(() => {
    supabase.rpc('receivables_split').then(({ data, error }) => {
      if (error) setError(error.message)
      setRows((data as Receivable[]) ?? [])
    })
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
  }, [supabase])

  const needle = query.toLocaleLowerCase('tr').trim()
  const visible = (rows ?? []).filter(row => receivableAmount(row, kind) >= 1
    && (!entity || String(row.entity_id) === entity)
    && (!needle || row.company.toLocaleLowerCase('tr').includes(needle)))
  const totals = new Map<string, number>()
  for (const row of visible) totals.set(row.currency, (totals.get(row.currency) ?? 0) + receivableAmount(row, kind))
  const sorted = sortRows(visible, sort, (row, key) => key === 'amount' ? receivableAmount(row, kind) : row[key])
  const entityName = new Map(entities.map(row => [row.id, row.name]))
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
  const date = (value: string | null) => value ? value.slice(0, 10).split('-').reverse().join('.') : '—'

  return <>
    <PageHeader title={kind === 'elden' ? tx('Elden alınacaklar', 'Cash receivables') : tx('Faturalı alınacaklar', 'Invoiced receivables')}
      subtitle={tx('Ödeme planı olan müşterilerde plandaki ayrıma, diğerlerinde siparişin fatura türüne göre hesaplanır.', 'Split by the collection plan where a customer has one, otherwise by each order’s invoice type.')}
      filter={<div className="flex gap-1 rounded-xl border border-line bg-white p-1">
        {([['elden', tx('Elden', 'Cash')], ['faturali', tx('Faturalı', 'Invoiced')]] as const).map(([value, label]) =>
          <button key={value} type="button" aria-pressed={kind === value} onClick={() => router.replace(`/alinacaklar?tur=${value}`)}
            className={`rounded-lg px-3 py-1.5 text-xs ${kind === value ? 'bg-brand text-white' : 'text-ink'}`}>{label}</button>)}
      </div>} />
    {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}
    <Card className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
      <div>
        <p className="text-xs font-semibold text-muted">{tx('Müşteri', 'Customers')}</p>
        <p className="text-xl font-bold tabular">{rows ? visible.length : '—'}</p>
      </div>
      {[...totals].sort(([a], [b]) => Number(b === 'TRY') - Number(a === 'TRY')).map(([currency, amount]) => <div key={currency}>
        <p className="text-xs font-semibold text-muted">{tx('Toplam', 'Total')} · {currency}</p>
        <p className="text-xl font-bold tabular text-orange-800">{money(amount, currency, false)}</p>
      </div>)}
    </Card>
    <Card className="mb-3 flex flex-wrap items-center gap-2 p-3">
      <div className="relative min-w-56 flex-1">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" autoComplete="off" className={`${field} w-full pl-9`} value={query} onChange={event => setQuery(event.target.value)}
          aria-label={tx('Müşteri ara', 'Search customers')} placeholder={tx('Müşteri ara', 'Search customers')} />
      </div>
      <FilterSelect className={`${field} w-56`} value={entity} onChange={setEntity} aria-label={tx('Şirket', 'Company')}>
        <option value="">{tx('Tüm şirketler', 'All companies')}</option>
        {entities.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </FilterSelect>
    </Card>
    <Card className="overflow-x-auto">
      {!rows ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : !sorted.length ? <Empty>{tx('Alınacak yok.', 'Nothing to collect.')}</Empty> :
        <table className="w-full min-w-[640px] text-sm">
          <THead tint={TINT.payments}>
            <SortTh k="company" sort={sort} onSort={toggle} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
            <th className="px-3 py-2.5 text-left text-xs">{tx('Şirket', 'Company')}</th>
            <SortTh k="oldest_due" sort={sort} onSort={toggle} firstDir="asc">{tx('En eski vade', 'Oldest due')}</SortTh>
            <SortTh k="amount" sort={sort} onSort={toggle} align="right">{tx('Alınacak', 'To collect')}</SortTh>
          </THead>
          <tbody>
            {sorted.map(row => <tr key={`${row.company_id}-${row.entity_id}-${row.currency}`} className="border-t border-hairline">
              <td className="px-3 py-2"><Link href={`/musteriler/${row.company_id}`} className="font-semibold hover:text-brand hover:underline">{row.company}</Link></td>
              <td className="px-3 py-2 text-muted">{entityName.get(row.entity_id) ?? '—'}</td>
              <td className={`px-3 py-2 tabular ${row.oldest_due && row.oldest_due.slice(0, 10) < today ? 'text-red-700' : ''}`}>{date(row.oldest_due)}</td>
              <td className="px-3 py-2 text-right font-semibold tabular">{money(receivableAmount(row, kind), row.currency, false)}</td>
            </tr>)}
          </tbody>
        </table>}
    </Card>
    <p className="text-xs text-muted">{lang === 'tr' ? 'Kırmızı vade: gecikmiş.' : 'Red due date: overdue.'}</p>
  </>
}
