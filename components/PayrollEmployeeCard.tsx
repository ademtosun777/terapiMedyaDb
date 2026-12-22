'use client'

import { useState } from 'react'
import { FilterSelect } from '@/components/FilterSelect'
import Link from 'next/link'
import { ArrowLeft, Pencil, Printer } from 'lucide-react'
import { DashboardArea } from '@/components/DashboardCharts'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { PageTitle } from '@/components/PageTitle'
import { Badge, Button, Empty, Stat, field } from '@/components/ui'
import { payrollMoney, monthLabel, periodOf } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { PAYROLL_HISTORY_START, isArchivedPayrollPaid, payrollChartPoints, payrollComponents, payrollRemaining, roundMoney, type Payroll, type PayrollPayment } from '@/lib/payroll'

type HistoryPayment = PayrollPayment & { payroll_id: number }
type OutsourceItem = { period: string; project: string; kind: string; currency: string; amount: number }
type StatementColumn = 'period' | 'salary' | 'planChannel' | 'planAmount' | 'paidChannel' | 'paidAmount' | 'due'

export function PayrollEmployeeCard({ name, rows, payments, outsource, embedded }: {
  name: string; rows: Payroll[]; payments: HistoryPayment[]; outsource: OutsourceItem[]; embedded?: boolean
}) {
  const { lang, tx } = useLang()
  const [year, setYear] = useState('')
  const [currency, setCurrency] = useState('')
  const { sort, toggle } = useSort<StatementColumn>({ key: 'period', dir: 'desc' })
  const years = [...new Set(rows.map(row => row.period.slice(0, 4)))].sort().reverse()
  const shown = rows.filter(row => !year || row.period.startsWith(year + '-'))
    .sort((a, b) => b.period.localeCompare(a.period) || b.id - a.id)
  const currencies = [...new Set(rows.map(row => row.currency))]
  const chartCurrency = currencies.includes(currency) ? currency : currencies.includes('TRY') ? 'TRY' : currencies[0] ?? 'TRY'
  const paidByRecord = new Map<number, HistoryPayment[]>()
  const workByMonth = new Map<string, OutsourceItem[]>()
  const firstRecordByMonth = new Map<string, number>()
  for (const row of shown) {
    if (!firstRecordByMonth.has(row.period)) firstRecordByMonth.set(row.period, row.id)
  }
  for (const item of outsource) {
    const work = workByMonth.get(item.period) ?? []
    work.push(item)
    workByMonth.set(item.period, work)
  }
  for (const item of payments) {
    const list = paidByRecord.get(item.payroll_id) ?? []
    list.push(item)
    paidByRecord.set(item.payroll_id, list)
  }
  const totals = new Map<string, number>()
  const due = new Map<string, number>()
  const series = new Map<string, number>()
  const latest = shown[0]
  for (const row of rows) {
    if (row.currency === chartCurrency) series.set(row.period, (series.get(row.period) ?? 0) + Number(row.amount))
  }
  const chartEnd = [periodOf(), ...series.keys()].sort().at(-1) ?? periodOf()
  const items = shown.map(row => {
    const paid = paidByRecord.get(row.id) ?? []
    const outstanding = row.payment_method ? roundMoney(payrollComponents
      .filter(([kind]) => kind !== 'sgk').reduce((sum, [kind]) => sum + payrollRemaining(row, kind, paid), 0)) : isArchivedPayrollPaid(row) ? 0 : null
    if (outstanding !== null) due.set(row.currency, roundMoney((due.get(row.currency) ?? 0) + outstanding))
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + Number(row.amount))
    const plan = row.payment_method ? [
      { name: tx('Şirket havalesi', 'Company transfer'), amount: Number(row.official_amount) },
      { name: tx('Banka', 'Bank'), amount: Number(row.bank_amount) - Number(row.official_amount) },
      { name: tx('Nakit Ödeme', 'Cash payment'), amount: Number(row.cash_amount) },
    ].filter(item => item.amount > 0) : []
    return { row, paid: paid.filter(item => item.component !== 'sgk'), outstanding, plan }
  })
  const formatTotals = (values: Map<string, number>) => [...values].map(([code, amount]) => payrollMoney(amount, code)).join(' · ') || '—'
  const position = rows.find(row => row.position)?.position
  const paymentChannels = {
    official: tx('Şirket havalesi', 'Company transfer'),
    transfer: tx('Banka', 'Bank'),
    cash: tx('Nakit Ödeme', 'Cash payment'),
    sgk: tx('SGK', 'Insurance'),
  }
  const sortedItems = sortRows(items, sort, ({ row, paid, outstanding, plan }, key) => {
    switch (key) {
      case 'period': return row.period
      case 'salary': return Number(row.amount)
      case 'planChannel': return plan.map(item => item.name).join(', ')
      case 'planAmount': return plan.length ? plan.reduce((sum, item) => sum + item.amount, 0) : null
      case 'paidChannel': return paid.map(item => paymentChannels[item.component]).join(', ')
      case 'paidAmount': return paid.length ? paid.reduce((sum, item) => sum + Number(item.credited), 0) : null
      case 'due': return outstanding
    }
  })
  function print() {
    const previous = document.title
    document.title = `${tx('Maaş Bordrosu', 'Payroll Statement')} - ${name}`
    window.print()
    document.title = previous
  }

  return <main className={embedded ? 'p-1 print:p-0' : 'mx-auto max-w-[1120px] px-4 py-5 print:p-0'}>
    {!embedded && <PageTitle>{`${tx('Maaş Bordrosu', 'Payroll Statement')} · ${name}`}</PageTitle>}
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
      {!embedded && <Link href="/maaslar" className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-brand">
        <ArrowLeft size={15} />{tx('Maaşlar', 'Payroll')}
      </Link>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <FilterSelect className={field} value={year} aria-label={tx('Bordro yılı', 'Statement year')} onChange={value => setYear(value)}>
          <option value="">{tx('Tüm dönemler', 'All periods')}</option>
          {years.map(value => <option key={value}>{value}</option>)}
        </FilterSelect>
        <Button onClick={print}><span className="inline-flex items-center gap-1.5"><Printer size={15} />{tx('Yazdır / PDF', 'Print / PDF')}</span></Button>
      </div>
    </div>

    <article className="sheet overflow-hidden rounded-2xl border border-line bg-white print:overflow-visible print:rounded-none print:border-0">
      <header className="flex items-center justify-between gap-4 border-b border-hairline bg-[#fcf7f3] px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className="text-xs text-gray-600">Terapi Medya · {tx('Maaş Bordrosu', 'Payroll Statement')}</p>
          <h1 className="mt-0.5 text-xl font-bold text-ink">{name}</h1>
          {position && <p className="text-xs text-gray-600">{position}</p>}
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/terapi-logo-reports.png" alt="Terapi Medya" width={58} height={58} className="size-[58px] shrink-0 object-contain" />
      </header>
      <div className="space-y-3 p-3 sm:p-4">
        <section className="grid gap-2 sm:grid-cols-3">
          <Stat label={tx('Bordro toplamı', 'Total salary')} value={formatTotals(totals)} tint="color-mix(in srgb, #f3effa var(--tm), transparent)" />
          <Stat label={tx('Son kayıtlı maaş', 'Latest recorded salary')} value={latest ? payrollMoney(latest.amount, latest.currency) : '—'}
            hint={latest ? monthLabel(latest.period, lang) : undefined} tint="color-mix(in srgb, #eef5fa var(--tm), transparent)" />
          <Stat label={tx('Kalan maaş borcu', 'Outstanding salary')} value={formatTotals(due)} tint="color-mix(in srgb, #fdf1ec var(--tm), transparent)" />
        </section>

        {series.size > 0 && <section className="print:break-inside-avoid">
            {currencies.length > 1 && <select className={`mb-2 ${field} print:hidden`} value={chartCurrency}
              aria-label={tx('Grafik para birimi', 'Chart currency')} onChange={event => setCurrency(event.target.value)}>
              {currencies.map(code => <option key={code}>{code}</option>)}
            </select>}
            <DashboardArea compact title={tx('Maaş Geçmişi', 'Salary History')} currency={chartCurrency} color="color-mix(in srgb, #9479C2 var(--im), #fff)"
              points={payrollChartPoints(PAYROLL_HISTORY_START, chartEnd, series)} />
        </section>}

        <section>
          <h2 className="mb-2 text-sm font-medium">{tx('Dönem ve Ödeme Dökümü', 'Period and Payment Details')}</h2>
          {items.length === 0 ? <Empty>{tx('Bu dönemde maaş kaydı yok.', 'There are no salary records in this period.')}</Empty> :
            <div className="overflow-x-auto rounded-xl border border-line print:overflow-visible">
              <table className="w-full min-w-[650px] text-left text-xs print:min-w-0">
                <thead className="bg-[#fdf1ec] print:table-header-group"><tr>
                  <SortTh k="period" sort={sort} onSort={toggle}>{tx('Dönem', 'Period')}</SortTh>
                  <SortTh k="salary" sort={sort} onSort={toggle} align="right">{tx('Maaş', 'Salary')}</SortTh>
                  <SortTh k="planChannel" sort={sort} onSort={toggle} firstDir="asc">{tx('Planlanan kanal', 'Planned channel')}</SortTh>
                  <SortTh k="planAmount" sort={sort} onSort={toggle} align="right">{tx('Planlanan tutar', 'Planned amount')}</SortTh>
                  <SortTh k="paidChannel" sort={sort} onSort={toggle} firstDir="asc">{tx('Ödeme kanalı', 'Payment channel')}</SortTh>
                  <SortTh k="paidAmount" sort={sort} onSort={toggle} align="right">{tx('Ödenen tutar', 'Amount paid')}</SortTh>
                  <SortTh k="due" sort={sort} onSort={toggle} align="right">{tx('Kalan', 'Outstanding')}</SortTh>
                  <th className="px-3 py-2.5 print:hidden"><span className="sr-only">{tx('Düzenle', 'Edit')}</span></th>
                </tr></thead>
                <tbody>{sortedItems.map(({ row, paid, outstanding, plan }) => <tr key={row.id} className="border-t border-hairline align-top">
                  <td className="px-3 py-2.5">
                    <span className="whitespace-nowrap">{monthLabel(row.period, lang)}</span>
                    {firstRecordByMonth.get(row.period) === row.id && workByMonth.get(row.period)?.map((item, index) => <p key={index} className="mt-0.5 text-[11px] text-gray-600">
                      {item.project} · <span className="whitespace-nowrap tabular">{payrollMoney(item.amount, item.currency)}</span>
                    </p>)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular">{payrollMoney(row.amount, row.currency)}</td>
                  <td className="px-3 py-2.5">
                    {plan.length ? plan.map(item => <p key={item.name} className="whitespace-nowrap leading-5">{item.name}</p>) : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular">
                    {plan.length ? plan.map(item => <p key={item.name} className="leading-5">{payrollMoney(item.amount, row.currency)}</p>) : '—'}
                  </td>
                  <td className="px-3 py-2.5">
                    {paid.map(item => <p key={item.id} className="whitespace-nowrap leading-5">
                      {paymentChannels[item.component]}
                      <span className="text-gray-600"> · {fmtDate(item.expense.expense_date, lang)}{item.expense.account?.name ? ` · ${item.expense.account.name}` : ''}</span>
                    </p>)}
                    {outstanding === 0 && <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />{tx('Ödendi', 'Paid')}
                    </span>}
                    {outstanding !== null && outstanding > 0 && <Badge tone="red">{outstanding < Number(row.amount) ? tx('Kısmi ödeme', 'Partly paid') : tx('Ödenmedi', 'Unpaid')}</Badge>}
                    {outstanding === null && <span className="text-gray-600">{tx('Arşiv · ödeme ayrıntısı yok', 'Archive · no payment details')}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular">
                    {paid.length ? paid.map(item => <p key={item.id} className="leading-5">{payrollMoney(item.expense.amount, item.expense.currency)}</p>) : '—'}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular">{outstanding === null ? '—' : payrollMoney(outstanding, row.currency)}</td>
                  <td className="px-3 py-2 print:hidden">
                    <Link href={`/maaslar?donem=${row.period}&kayit=${row.id}`} target={embedded ? '_blank' : undefined}
                      rel={embedded ? 'noopener' : undefined} className="inline-flex rounded-md p-1 text-muted hover:bg-brand-soft hover:text-brand"
                      title={tx('Maaş ve ödemeleri düzenle', 'Edit salary and payments')}
                      aria-label={`${monthLabel(row.period, lang)} · ${tx('Maaş ve ödemeleri düzenle', 'Edit salary and payments')}`}>
                      <Pencil size={14} />
                    </Link>
                  </td>
                </tr>)}</tbody>
              </table>
            </div>}
        </section>
      </div>
    </article>
  </main>
}
