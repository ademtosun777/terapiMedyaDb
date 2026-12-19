'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Download, Search } from 'lucide-react'
import { downloadDebtorJpg } from '@/lib/debtorImage'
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
  const params = useSearchParams()
  const focus = params.get('tur')
  const { lang, tx } = useLang()
  const [rows, setRows] = useState<Receivable[] | null>(null)
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [error, setError] = useState('')
  const [entity, setEntity] = useState('')
  const [query, setQuery] = useState('')

  useEffect(() => {
    supabase.rpc('receivables_split').then(({ data, error }) => {
      if (error) setError(error.message)
      setRows((data as Receivable[]) ?? [])
    })
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
  }, [supabase])

  const needle = query.toLocaleLowerCase('tr').trim()
  const base = (rows ?? []).filter(row => (!entity || String(row.entity_id) === entity)
    && (!needle || row.company.toLocaleLowerCase('tr').includes(needle)))

  return <>
    <PageHeader title={tx('Borçlu Listesi', 'Debtors')}
      subtitle={tx('Ödeme planı olan müşterilerde plandaki ayrıma, diğerlerinde siparişin fatura türüne göre hesaplanır.', 'Split by the collection plan where a customer has one, otherwise by each order’s invoice type.')} />
    {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}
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
    <div className="grid items-start gap-3 lg:grid-cols-2">
      <ReceivableList kind="elden" rows={rows && base} highlight={focus === 'elden'} />
      <ReceivableList kind="faturali" rows={rows && base} highlight={focus === 'faturali'} />
    </div>
    <p className="mt-2 text-xs text-muted">{lang === 'tr' ? 'Kırmızı vade: gecikmiş.' : 'Red due date: overdue.'}</p>
  </>
}

function kindTotals(rows: Receivable[], kind: ReceivableKind) {
  const visible = rows.filter(row => receivableAmount(row, kind) >= 1)
  const totals = new Map<string, number>()
  for (const row of visible) totals.set(row.currency, (totals.get(row.currency) ?? 0) + receivableAmount(row, kind))
  return { count: visible.length, totals: [...totals].sort(([a], [b]) => Number(b === 'TRY') - Number(a === 'TRY')) }
}

function ReceivableList({ kind, rows, highlight }: { kind: ReceivableKind; rows: Receivable[] | null; highlight: boolean }) {
  const { tx } = useLang()
  const { sort, toggle } = useSort<'company' | 'amount' | 'oldest_due'>({ key: 'amount', dir: 'desc' })
  const visible = (rows ?? []).filter(row => receivableAmount(row, kind) >= 1)
  const { totals } = kindTotals(rows ?? [], kind)
  const sorted = sortRows(visible, sort, (row, key) => key === 'amount' ? receivableAmount(row, kind) : row[key])
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
  const date = (value: string | null) => value ? value.slice(0, 10).split('-').reverse().join('.') : '—'
  const title = kind === 'elden' ? tx('Elden borçlular', 'Cash debtors') : tx('Faturalı borçlular', 'Invoiced debtors')
  function exportJpg() {
    downloadDebtorJpg({
      title,
      subtitle: tx(`${sorted.length} müşteri · ${date(today)}`, `${sorted.length} customers · ${date(today)}`),
      headers: [tx('Müşteri', 'Customer'), tx('En eski vade', 'Oldest due'), tx('Tutar', 'Amount')],
      lines: sorted.map(row => ({ company: row.company, due: date(row.oldest_due), amount: money(receivableAmount(row, kind), row.currency, false), overdue: Boolean(row.oldest_due && row.oldest_due.slice(0, 10) < today) })),
      totals: totals.map(([currency, amount]) => money(amount, currency, false)),
      file: `${kind === 'elden' ? 'elden-borclular' : 'faturali-borclular'}-${today}.jpg`,
    })
  }
  return <Card className={`glass-table overflow-hidden ${highlight ? '!border-brand' : ''}`}>
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-2">
      <div>
        <p className="text-sm font-bold">{title}</p>
        <p className="text-xs text-muted">{rows ? tx(`${visible.length} müşteri`, `${visible.length} customers`) : '—'}</p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={exportJpg} disabled={!sorted.length} title={tx('JPG indir', 'Download JPG')} aria-label={tx('JPG indir', 'Download JPG')}
          className="grid size-8 place-items-center rounded-lg border border-line text-muted hover:text-brand disabled:opacity-40"><Download size={15} /></button>
        {(totals.length ? totals : [['TRY', 0] as [string, number]]).map(([currency, amount]) =>
        <span key={currency} className="rounded-lg border border-red-200 bg-red-50 px-3 py-1 text-sm font-semibold tabular text-red-700">{money(amount, currency, false)}</span>)}</div>
    </div>
    <div className="overflow-x-auto">
      {!rows ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : !sorted.length ? <Empty>{tx('Borçlu yok.', 'No debtors.')}</Empty> :
        <table className="w-full text-sm">
          <THead tint={TINT.payments}>
            <SortTh k="company" sort={sort} onSort={toggle} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
            <SortTh k="oldest_due" sort={sort} onSort={toggle} firstDir="asc">{tx('En eski vade', 'Oldest due')}</SortTh>
            <SortTh k="amount" sort={sort} onSort={toggle} align="right">{tx('Tutar', 'Amount')}</SortTh>
          </THead>
          <tbody>
            {sorted.map(row => <tr key={`${row.company_id}-${row.entity_id}-${row.currency}`} className="border-t border-hairline">
              <td className="px-3 py-2"><Link href={`/musteriler/${row.company_id}`} className="font-semibold hover:text-brand hover:underline">{row.company}</Link></td>
              <td className={`whitespace-nowrap px-3 py-2 tabular ${row.oldest_due && row.oldest_due.slice(0, 10) < today ? 'text-red-700' : ''}`}>{date(row.oldest_due)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular text-red-700">{money(receivableAmount(row, kind), row.currency, false)}</td>
            </tr>)}
          </tbody>
        </table>}
    </div>
  </Card>
}
