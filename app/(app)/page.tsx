'use client'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { TINT, money } from '@/lib/format'
import { Card, Empty, PageHeader, Stat, field } from '@/components/ui'
import { DateRangeFilter, defaultRange, rangeDates } from '@/components/DateRange'
import { RatesCard } from '@/components/RatesCard'
import { AccountBalanceTotal } from '@/components/AccountBalanceTotal'

type Summary = {
  billed: number; billed_net: number; cost: number; collected: number; expense: number; order_count: number
  overdue_try: number
  active_team: number; customer_count: number; subscriber_count: number; unpaid_count: number; debtor_count: number
  receivable: { currency: string; amount: number; amount_try: number; companies: number }[]
  debtors: { id: number; name: string; currency: string; amount: number; oldest_due: string; orders: number }[]
}

export default function Dashboard() {
  const { sort, toggle } = useSort<'customer' | 'amount' | 'default'>({ key: 'default', dir: 'desc' })
  const { me } = useMe()
  const { lang, tx } = useLang()
  const router = useRouter()
  const [range, setRange] = useState(() => defaultRange('month'))
  const { from, to } = rangeDates(range)
  const [entity, setEntity] = useState<string>('')
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [data, setData] = useState<Summary | null>(null)
  const [error, setError] = useState('')

  // Reklamcılar doğrudan kendi panellerine gider.
  useEffect(() => { if (me?.role === 'reklamci') router.replace('/reklam') }, [me, router])

  useEffect(() => {
    createClient().from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
  }, [])

  useEffect(() => {
    let live = true
    createClient()
      .rpc('dashboard_summary_range', { p_from: from, p_to: to, p_entity: entity ? Number(entity) : null })
      .then(({ data, error }) => {
        if (!live) return
        if (error) setError(error.message)
        else { setError(''); setData(data as Summary) }
      })
    return () => { live = false }
  }, [from, to, entity])

  const receivableTry = data?.receivable.reduce((s, r) => s + Number(r.amount_try), 0) ?? 0
  const profit = data ? Number(data.billed_net) - Number(data.cost) - Number(data.expense) : 0
  const m = (v: number) => money(v, 'TRY', false)

  return (
    <>
      <PageHeader title={tx('Genel Bakış', 'Dashboard')}
        subtitle={tx("Tutarlar TL'ye her kaydın kendi kuruyla çevrilir", 'Amounts are converted to TRY at each record’s own rate')}>
        <select value={entity} onChange={e => setEntity(e.target.value)} className={field} aria-label={tx('Şirket', 'Company')}>
          <option value="">{tx('Tüm şirketler', 'All companies')}</option>
          {entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>

      </PageHeader>

      <div className="mb-3"><DateRangeFilter value={range} onChange={setRange} /></div>

      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}
      {(me?.role === 'admin' || me?.role === 'user') && <AccountBalanceTotal />}

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
            <Stat label={tx('Aktif Terapi Team üyesi', 'Active Terapi Team members')} value={String(data.active_team)} />
            <Stat label={tx('Toplam müşteri', 'Total customers')} value={String(data.customer_count)} />
            <Stat label={tx('Aktif abone müşteri', 'Active subscriber customers')} value={String(data.subscriber_count)} />
            <Stat label={tx('Ödenmeyen kalem', 'Unpaid items')} value={String(data.unpaid_count)} />
            <Stat label={tx('Borçlu müşteri', 'Customers with open balances')} value={String(data.debtor_count)} />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
            <Stat label={tx('Ciro (KDV hariç)', 'Revenue (excl. VAT)')} value={m(data.billed_net)}
              hint={tx(`${data.order_count} sipariş · KDV dahil ${m(data.billed)}`, `${data.order_count} orders · incl. VAT ${m(data.billed)}`)} />
            <Stat label={tx('Tahsilat', 'Collected')} value={m(data.collected)} tone="green" />
            <Stat label={tx('Gider', 'Expenses')} value={m(data.expense)} hint={tx(`Dış maliyet ${m(data.cost)}`, `Outsourcing cost ${m(data.cost)}`)} />
            <Stat label={tx('Net kâr (tahmini)', 'Net profit (estimate)')} value={m(profit)} tone={profit < 0 ? 'red' : 'green'}
              hint={tx('Ciro − maliyet − gider', 'Revenue − cost − expenses')} />
            <Stat label={tx('Açık alacak', 'Receivables')} value={m(receivableTry)} tone="red"
              hint={tx(`Vadesi geçen ${m(data.overdue_try)}`, `Overdue ${m(data.overdue_try)}`)} />
          </div>

          <div className="max-w-3xl mb-4"><RatesCard /></div>

          <Card title={tx('En yüksek açık alacaklar', 'Largest open receivables')} tint={TINT.dashboard}
            icon={<AlertTriangle size={16} color="#E8673A" />} className="max-w-3xl">
            {data.debtors.length === 0 ? <Empty>{tx('Açık alacak yok.', 'No open receivables.')}</Empty> : (
              <table className="w-full text-sm">
                <thead><tr>
                  <SortTh k="customer" sort={sort} onSort={toggle} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
                  <SortTh k="amount" sort={sort} onSort={toggle} align="right">{tx('Açık alacak', 'Receivable')}</SortTh>
                </tr></thead>
                <tbody>
                  {sortRows(data.debtors, sort, (d, key) => key === 'customer' ? d.name : key === 'amount' ? Number(d.amount) : null).map(d => (
                    <tr key={`${d.id}-${d.currency}`} className="border-t border-hairline first:border-t-0">
                      <td className="px-4 py-2">
                        <Link href={`/musteriler/${d.id}`} className="font-semibold hover:text-brand">{d.name}</Link>
                        <p className="text-xs text-muted">
                          {tx(`${d.orders} sipariş · en eski vade ${fmtDate(d.oldest_due, lang)}`, `${d.orders} orders · oldest due ${fmtDate(d.oldest_due, lang)}`)}
                        </p>
                      </td>
                      <td className="px-4 py-2 text-right tabular font-semibold" style={{ color: '#C2410C' }}>{money(d.amount, d.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {data.receivable.length > 1 && (
              <p className="px-4 py-3 border-t border-hairline text-xs text-muted">
                {tx('Para birimine göre', 'By currency')}: {data.receivable.map(r => money(r.amount, r.currency)).join(' · ')}
              </p>
            )}
          </Card>
        </>
      )}
    </>
  )
}
