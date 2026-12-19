'use client'

import { useEffect, useMemo, useState } from 'react'
import { FilterSelect } from '@/components/FilterSelect'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Activity, AlertTriangle, ArrowRight, BarChart3, ChartPie, Trophy } from 'lucide-react'
import { AccountBalanceTotal, useAccountRates } from '@/components/AccountBalanceTotal'
import { DashboardArea, DashboardPie } from '@/components/DashboardCharts'
import { DateRangeFilter, defaultRange, rangeDates } from '@/components/DateRange'
import { RatesCard } from '@/components/RatesCard'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { Card, Empty, Notice, PageHeader, Stat, THead, field } from '@/components/ui'
import { money, shiftPeriod, TINT } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { OrderTotalsCard } from '@/components/OrderTotalsCard'
import { receivableAmount, type Receivable, type ReceivableKind } from '@/lib/receivables'
import { createClient } from '@/lib/supabase/client'

type Metric = 'revenue' | 'cost' | 'expense' | 'salary' | 'collected' | 'ad_budget'
  | 'invoiced' | 'non_invoiced' | 'paid' | 'unpaid' | 'receivable' | 'overdue'
type MetricRow = { period: string; currency: string; metric: Metric; amount: number; amount_try: number }
type Ranking = { id: number; name: string; revenue: number; profit: number; orders: number }
type Debtor = { id: number; name: string; amount: number; oldest_due: string; orders: number }
type Summary = {
  active_team: number; customer_count: number; subscriber_count: number; order_count: number
  unpaid_count: number; debtor_count: number; monthly: MetricRow[]
  customers_profit: Ranking[]; services: Ranking[]; debtors: Debtor[]
}

const currencies = ['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF']
const orange = 'var(--brand)'
const blue = '#608DC5'
const green = '#43977B'
const purple = '#9479C2'

export default function Dashboard() {
  const { me } = useMe()
  const { lang, tx } = useLang()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [range, setRange] = useState(() => defaultRange('all'))
  const { from, to } = rangeDates(range)
  const [entity, setEntity] = useState('')
  const [reportCurrency, setReportCurrency] = useState('TRY')
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [receivables, setReceivables] = useState<Receivable[] | null>(null)
  const [grossResult, setGrossResult] = useState<{ key: string; rows: { currency: string; total: number }[] } | null>(null)
  const [result, setResult] = useState<{ key: string; data: Summary | null; error: string } | null>(null)
  const exchange = useAccountRates(me?.role !== 'reklamci')
  const reportRate = exchange.rates?.find(rate => rate.currency === reportCurrency)
  const divisor = reportCurrency === 'TRY' ? 1 : Number(reportRate?.rate_try) || null
  const key = JSON.stringify([from, to, entity])
  const data = result?.key === key ? result.data : null
  const error = result?.key === key ? result.error : ''

  useEffect(() => { if (me?.role === 'reklamci') router.replace('/reklam') }, [me, router])

  useEffect(() => {
    if (!me?.role || me.role === 'reklamci') return
    let live = true
    supabase.rpc('orders_totals_by_currency', { p_from: from, p_to: to, p_entity: entity ? Number(entity) : null, p_service: null, p_status: null, p_q: null, p_currency: null })
      .then(({ data }) => { if (live) setGrossResult({ key, rows: (data as { currency: string; total: number }[]) ?? [] }) })
    return () => { live = false }
  }, [entity, from, to, key, me, supabase])

  useEffect(() => {
    if (!me?.role || me.role === 'reklamci') return
    supabase.rpc('receivables_split').then(({ data }) => setReceivables((data as Receivable[]) ?? []))
  }, [me, supabase])

  useEffect(() => {
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
  }, [supabase])

  useEffect(() => {
    if (!me?.role || me.role === 'reklamci') return
    const controller = new AbortController()
    supabase.rpc('dashboard_insights', { p_from: from, p_to: to, p_entity: entity ? Number(entity) : null })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (!controller.signal.aborted) setResult({ key, data: data as Summary | null, error: error?.message ?? '' })
      })
    return () => controller.abort()
  }, [entity, from, to, key, me, supabase])

  const totals = new Map<Metric, number>()
  const chartTotals = new Map<Metric, number>()
  const native = new Map<Metric, Map<string, number>>()
  const monthly = new Map<string, Map<Metric, number>>()
  const currentMonth = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 7) + '-01'
  const lastCompletedMonth = shiftPeriod(currentMonth, -1)
  for (const row of data?.monthly ?? []) {
    const value = Number(row.amount_try) / (divisor ?? 1)
    totals.set(row.metric, (totals.get(row.metric) ?? 0) + value)
    if (row.period <= lastCompletedMonth) {
      chartTotals.set(row.metric, (chartTotals.get(row.metric) ?? 0) + value)
      const bucket = monthly.get(row.period) ?? new Map<Metric, number>()
      bucket.set(row.metric, (bucket.get(row.metric) ?? 0) + value)
      monthly.set(row.period, bucket)
    }
    const own = native.get(row.metric) ?? new Map<string, number>()
    own.set(row.currency, (own.get(row.currency) ?? 0) + Number(row.amount))
    native.set(row.metric, own)
  }

  const value = (metric: Metric) => totals.get(metric) ?? 0
  const format = (amount: number) => divisor ? money(amount, reportCurrency, false) : '—'
  const nativeHint = (metric: Metric) => [...(native.get(metric) ?? [])]
    .sort(([a], [b]) => a.localeCompare(b)).map(([code, amount]) => money(amount, code, false)).join(' · ')
  const profit = value('revenue') - value('cost') - value('expense')
  const chartValue = (metric: Metric) => chartTotals.get(metric) ?? 0
  const chartProfit = chartValue('revenue') - chartValue('cost') - chartValue('expense')
  const observed = [...monthly.keys()].sort()
  const start = from ? from.slice(0, 7) + '-01' : observed[0]
  const filterEnd = to ? to.slice(0, 7) + '-01' : lastCompletedMonth
  const end = filterEnd < lastCompletedMonth ? filterEnd : lastCompletedMonth
  const periods: string[] = []
  if (start && end) {
    for (let period = start; period <= end && periods.length < 240; period = shiftPeriod(period, 1)) periods.push(period)
  }
  const trend = (metric: 'profit' | 'salary' | 'expense' | 'ad_budget') => periods.map(period => {
    const bucket = monthly.get(period)
    const amount = (name: Metric) => bucket?.get(name) ?? 0
    return { period, value: metric === 'profit' ? amount('revenue') - amount('cost') - amount('expense') : amount(metric) }
  })
  const receivableRows = (receivables ?? []).filter(row => !entity || String(row.entity_id) === entity)
  const tryRate = (code: string) => code === 'TRY' ? 1 : Number(exchange.rates?.find(rate => rate.currency === code)?.rate_try) || 0
  const receivableTotal = (kind: ReceivableKind) => receivableRows.reduce((sum, row) => sum + receivableAmount(row, kind) * tryRate(row.currency), 0) / (divisor ?? 1)
  const gross = grossResult?.key === key ? grossResult.rows.reduce((sum, row) => sum + Number(row.total) * tryRate(row.currency), 0) / (divisor ?? 1) : null
  const receivableCount = (kind: ReceivableKind) => new Set(receivableRows.filter(row => receivableAmount(row, kind) >= 1).map(row => row.company_id)).size
  const counts = (count: number) => count.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB')
  const showBalance = me?.role === 'admin' || me?.role === 'user'

  return <>
    <PageHeader title={tx('Genel Bakış', 'Dashboard')} subtitle={tx('Seçili dönem ve şirkete göre işin özeti. Tutarlar seçili para biriminde, güncel kurla.', 'A summary of the business for the chosen period and company, in the chosen currency at the latest rate.')}
      filter={<DateRangeFilter value={range} onChange={setRange} />}>
      <RatesCard inline />
      {me?.role === 'muhasebe' && <select value={reportCurrency} onChange={event => setReportCurrency(event.target.value)} className={field} aria-label={tx('Rapor para birimi', 'Report currency')}>
        {currencies.map(code => <option key={code}>{code}</option>)}
      </select>}
      <FilterSelect value={entity} onChange={value => setEntity(value)} className={field} aria-label={tx('Şirket', 'Company')}>
        <option value="">{tx('Tüm şirketler', 'All companies')}</option>
        {entities.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </FilterSelect>
    </PageHeader>
    {error && <Notice tone="red">{error}</Notice>}
    <div className="mb-4 grid items-stretch gap-3 md:grid-cols-2 xl:grid-cols-3">
      {showBalance && <AccountBalanceTotal compact showDetails={false} currency={reportCurrency} exchange={exchange}
        onCurrency={setReportCurrency} />}
      <Card className="grid min-w-0 grid-cols-3 gap-px overflow-hidden !bg-line">
        {([
          [tx('Aktif Terapi Team', 'Active Terapi Team'), data?.active_team],
          [tx('Toplam müşteri', 'Total customers'), data?.customer_count],
          [tx('Aktif abone', 'Active subscribers'), data?.subscriber_count],
          [tx('Toplam sipariş', 'Total orders'), data?.order_count],
          [tx('Ödenmeyen kalem', 'Unpaid items'), data?.unpaid_count, true],
          [tx('Borçlu müşteri', 'Customers with open balances'), data?.debtor_count, true],
        ] as const).map(([label, count, emphasized]) => (
          <div key={label} className="bg-white px-3 py-2">
            <p className="text-xs text-gray-600">{label}</p>
            <p className={`mt-0.5 text-lg font-bold tabular ${emphasized ? 'text-[#ad575e]' : ''}`}>{count == null ? '—' : counts(count)}</p>
          </div>
        ))}
      </Card>
      <OrderTotalsCard className="h-full md:col-span-2 xl:col-span-1" currency={reportCurrency} from={from} to={to} entity={entity} rates={exchange.rates} finance={me?.role === 'admin' || me?.role === 'user' || me?.role === 'muhasebe'} />
    </div>
    {!data && !error && <Empty>{tx('Genel bakış yükleniyor…', 'Loading dashboard…')}</Empty>}
    {data && <>
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={tx('Toplam gelir (KDV dahil)', 'Total income (incl. VAT)')} value={gross === null || !divisor ? '—' : format(gross)} hint={tx('Siparişlerin KDV dahil toplamı', 'Orders including VAT')} />
        <Stat label={tx('Toplam ciro (KDV hariç)', 'Total revenue (excl. VAT)')} value={format(value('revenue'))} hint={nativeHint('revenue')} />
        <Stat label={tx('Toplam gider', 'Total expenses')} value={format(value('expense'))} hint={tx(`Maaş ödemeleri: ${format(value('salary'))}`, `Salary payments: ${format(value('salary'))}`)} />
        <Stat label={tx('Net kâr (tahmini)', 'Net profit (estimate)')} value={format(profit)}
          tint={profit < 0 ? 'color-mix(in srgb, #fbebe7 var(--tm), transparent)' : 'color-mix(in srgb, #e4f3ea var(--tm), transparent)'} textColor={profit < 0 ? 'color-mix(in srgb, #863c34 var(--im), #fff)' : 'color-mix(in srgb, #235744 var(--im), #fff)'}
          hint={tx('Ciro − dış maliyet − gider', 'Revenue − outsourcing costs − expenses')} />
      </div>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">

        <Link href="/alinacaklar?tur=elden" className="group block rounded-2xl border border-line bg-white p-4 transition hover:border-brand">
          <p className="flex items-center justify-between text-xs font-semibold text-muted">{tx('Borçlular - Elden', 'Debtors - Cash')}<ArrowRight size={14} className="text-muted group-hover:text-brand" /></p>
          <p className="mt-1 text-2xl font-bold tabular text-red-700">{receivables && divisor ? format(receivableTotal('elden')) : '—'}</p>
          <p className="mt-1 text-xs text-muted">{receivables ? tx(`${receivableCount('elden')} müşteri · `, `${receivableCount('elden')} customers · `) : ''}{tx('Plana ve faturasız siparişlere göre', 'By plan and non-invoiced orders')}</p>
        </Link>
        <Link href="/alinacaklar?tur=faturali" className="group block rounded-2xl border border-line bg-white p-4 transition hover:border-brand">
          <p className="flex items-center justify-between text-xs font-semibold text-muted">{tx('Borçlular - Faturalı', 'Debtors - Invoiced')}<ArrowRight size={14} className="text-muted group-hover:text-brand" /></p>
          <p className="mt-1 text-2xl font-bold tabular text-red-700">{receivables && divisor ? format(receivableTotal('faturali')) : '—'}</p>
          <p className="mt-1 text-xs text-muted">{receivables ? tx(`${receivableCount('faturali')} müşteri · `, `${receivableCount('faturali')} customers · `) : ''}{tx('Faturalı ve tevkifatlı', 'Invoiced and withholding')}</p>
        </Link>
        <div className="bg-white rounded-2xl p-4 border border-line" style={{ background: 'linear-gradient(135deg, color-mix(in srgb, #f1f1f14a var(--tm), #39292059), color-mix(in srgb, #df792e var(--tm), #d96b2a5c))' }}>
          <p className="text-xs font-semibold" style={{ color: 'color-mix(in srgb, #7a3712 var(--im), #ffd9bd)' }}>{tx('Toplam alacak', 'Total receivables')}</p>
          <p className="mt-1 text-2xl font-bold tabular" style={{ color: 'color-mix(in srgb, #eaeaea var(--im), #ededed)' }}>{format(value('receivable'))}</p>
          {nativeHint('receivable') && <p className="mt-1 text-[11px]" style={{ color: 'color-mix(in srgb, #7a3712 var(--im), #ffd9bd)' }}>{nativeHint('receivable')}</p>}
        </div>
        <Stat label={tx('Toplam tahsilat', 'Total collected')} value={format(value('collected'))} tone="green" hint={nativeHint('collected')} />
      </div>
      {divisor && <>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-medium"><ChartPie size={15} className="text-brand" />{tx('Finansal dağılım', 'Financial breakdown')}</h2>
        <div className="mb-5 grid gap-3 lg:grid-cols-3">
          <DashboardPie title={tx('Kâr / Gider', 'Profit / Expenses')} currency={reportCurrency}
            message={chartProfit < 0 ? tx('Net zarar, pasta dilimi olarak gösterilmez.', 'A net loss is excluded from the chart slices.') : undefined}
            slices={[{ label: chartProfit < 0 ? tx('Net zarar', 'Net loss') : tx('Net kâr', 'Net profit'), value: chartProfit, color: green },
            { label: tx('Gider', 'Expenses'), value: chartValue('expense'), color: orange }]} />
          <DashboardPie title={tx('Faturalı / Faturasız', 'Invoiced / Non-invoiced')} currency={reportCurrency}
            slices={[{ label: tx('Faturalı', 'Invoiced'), value: chartValue('invoiced'), color: 'color-mix(in srgb, #312c2cff var(--im), #8695e7ff)' },
            { label: tx('Faturasız', 'Non-invoiced'), value: chartValue('non_invoiced'), color: '#F29B49' }]} />
          <DashboardPie title={tx('Ödenen / Ödenmeyen', 'Paid / Unpaid')} currency={reportCurrency}
            slices={[{ label: tx('Ödenen', 'Paid'), value: chartValue('paid'), color: green },
            { label: tx('Ödenmeyen', 'Unpaid'), value: chartValue('unpaid'), color: orange }]} />
        </div>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-medium"><Activity size={15} className="text-brand" />{tx('Aylık performans', 'Monthly performance')}</h2>
        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <DashboardArea title={tx('Net kâr', 'Net profit')} color={green} points={trend('profit')} currency={reportCurrency} />
          <DashboardArea title={tx('Maaş ödemeleri', 'Salary payments')} color={purple} points={trend('salary')} currency={reportCurrency} />
          <DashboardArea title={tx('Giderler', 'Expenses')} color={orange} points={trend('expense')} currency={reportCurrency} />
          <DashboardArea title={tx('Yönetilen Reklam Bütçesi', 'Managed Ad Budget')} color={blue} points={trend('ad_budget')} currency={reportCurrency} />
        </div>
      </>}
      <div className="mb-5 grid gap-3 xl:grid-cols-3">
        <Card title={tx('En iyi 15 müşteri', 'Top 15 customers')} icon={<Trophy size={16} className="text-brand" />} tint={TINT.dashboard}>
          <RankingTable rows={data.customers_profit} metric="profit" customer format={amount => format(amount / (divisor ?? 1))} />
        </Card>
        <Card title={tx('En kârlı 15 hizmet', 'Top 15 services by profit')} icon={<BarChart3 size={16} className="text-brand" />} tint={TINT.dashboard}>
          <RankingTable rows={data.services} metric="profit" format={amount => format(amount / (divisor ?? 1))} />
        </Card>
        <Card title={tx('En yüksek açık alacaklar', 'Largest open receivables')} icon={<AlertTriangle size={16} className="text-brand" />} tint={TINT.dashboard}>
          <DebtorTable rows={data.debtors} format={amount => format(amount / (divisor ?? 1))} />
        </Card>
      </div>
    </>}
  </>
}

function RankingTable({ rows, metric, customer, format }: {
  rows: Ranking[]; metric: 'revenue' | 'profit'; customer?: boolean; format: (amount: number) => string
}) {
  const { tx } = useLang()
  const { sort, toggle } = useSort<'name' | 'amount'>({ key: 'amount', dir: 'desc' })
  if (!rows.length) return <Empty>{tx('Bu dönemde sipariş yok.', 'No orders in this period.')}</Empty>
  return <table className="w-full text-sm">
    <THead tint={TINT.dashboard}>
      <SortTh k="name" sort={sort} onSort={toggle} firstDir="asc">{customer ? tx('Müşteri', 'Customer') : tx('Hizmet', 'Service')}</SortTh>
      <SortTh k="amount" sort={sort} onSort={toggle} align="right">{metric === 'revenue' ? tx('Ciro', 'Revenue') : tx('Brüt kâr', 'Gross profit')}</SortTh>
    </THead>
    <tbody>{sortRows(rows, sort, (row, key) => key === 'name' ? row.name : Number(row[metric])).map(row => <tr key={row.id} className="border-t border-hairline">
      <td className="px-3 py-2">{customer ? <Link href={`/musteriler/${row.id}`} className="hover:text-brand hover:underline">{row.name}</Link> : row.name}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular">{format(row[metric])}</td>
    </tr>)}</tbody>
  </table>
}

function DebtorTable({ rows, format }: { rows: Debtor[]; format: (amount: number) => string }) {
  const { lang, tx } = useLang()
  const { sort, toggle } = useSort<'name' | 'amount'>({ key: 'amount', dir: 'desc' })
  if (!rows.length) return <Empty>{tx('Açık alacak yok.', 'No open receivables.')}</Empty>
  return <table className="w-full text-sm">
    <THead tint={TINT.dashboard}>
      <SortTh k="name" sort={sort} onSort={toggle} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
      <SortTh k="amount" sort={sort} onSort={toggle} align="right">{tx('Açık alacak', 'Receivable')}</SortTh>
    </THead>
    <tbody>{sortRows(rows, sort, (row, key) => key === 'name' ? row.name : Number(row.amount)).map(row => <tr key={row.id} className="border-t border-hairline">
      <td className="px-3 py-2"><Link href={`/musteriler/${row.id}`} className="hover:text-brand hover:underline">{row.name}</Link>
        <p className="text-xs text-gray-600">{row.orders} {tx('sipariş', 'orders')} · {fmtDate(row.oldest_due, lang)}</p>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular text-brand">{format(row.amount)}</td>
    </tr>)}</tbody>
  </table>
}
