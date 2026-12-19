'use client'

import { useEffect, useMemo, useState } from 'react'
import { FilterSelect } from '@/components/FilterSelect'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { DateRangeFilter, defaultRange, rangeDates } from '@/components/DateRange'
import { PagedRows } from '@/components/Pager'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { Card, Empty, Notice, PageHeader, SummaryStrip, THead, field } from '@/components/ui'
import { createClient } from '@/lib/supabase/client'
import { money, monthLabel, TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { useMe } from '@/lib/me'

type Spend = {
  id: number; period: string; spend: number; spend_currency: string
  subscription: { company_id: number; company: { name: string }; service: { name: string } }
}

export function CustomerAdHistory({ companyId }: { companyId: string }) {
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx, tn } = useLang()
  const { me } = useMe()
  const ownHistory = me?.role === 'reklamci'
  const [range, setRange] = useState(defaultRange)
  const [rows, setRows] = useState<Spend[] | null>(null)
  const [error, setError] = useState('')
  const [company, setCompany] = useState(companyId)
  const [service, setService] = useState('')
  const [query, setQuery] = useState('')
  const { sort, toggle } = useSort<'period' | 'company' | 'service' | 'spend'>({ key: 'period', dir: 'desc' })
  const { from, to } = rangeDates(range)

  useEffect(() => {
    if (!me) return
    const controller = new AbortController()
    async function load() {
      const all: Spend[] = []
      const batch = 500
      for (let offset = 0; !controller.signal.aborted; offset += batch) {
        const request = ownHistory ? supabase.rpc('assigned_ad_spend_history') : supabase.from('ad_spends')
          .select('id,period,spend,spend_currency,subscription:subscriptions!inner(company_id,company:companies!inner(name),service:services!inner(name))')
        const { data, error } = await request.order('period', { ascending: false }).order('id', { ascending: false })
          .range(offset, offset + batch - 1).abortSignal(controller.signal)
        if (controller.signal.aborted) return
        if (error) { setError(error.message); setRows([]); return }
        all.push(...(data as unknown as Spend[]))
        if (data.length < batch) { setRows(all); return }
      }
    }
    void load()
    return () => controller.abort()
  }, [supabase, me, ownHistory])

  const source = rows ?? []
  const companies = [...new Map(source.map(row => [row.subscription.company_id, row.subscription.company.name])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], lang))
  const services = [...new Set(source.map(row => row.subscription.service.name))].sort((a, b) => a.localeCompare(b, lang))
  const needle = query.trim().toLocaleLowerCase(lang)
  const visible = source.filter(row =>
    (!from || row.period >= from.slice(0, 7) + '-01') && (!to || row.period <= to)
    && (!company || row.subscription.company_id === Number(company))
    && (!service || row.subscription.service.name === service)
    && (!needle || row.subscription.company.name.toLocaleLowerCase(lang).includes(needle)))
  const sorted = sortRows(visible, sort, (row, key) => ({
    period: row.period, company: row.subscription.company.name, service: row.subscription.service.name, spend: Number(row.spend),
  })[key])
  const totals = new Map<string, number>()
  for (const row of visible) totals.set(row.spend_currency, (totals.get(row.spend_currency) ?? 0) + Number(row.spend))

  return <>
    <PageHeader title={ownHistory ? tx('Bütçe Geçmişim', 'My Budget History') : tx('Reklam Bütçeleri', 'Ad Budgets')}
      subtitle={tx('Aylara göre müşteri reklam bütçeleri ve platformlar.', 'Monthly customer ad budgets by platform.')}
      filter={<DateRangeFilter value={range} onChange={setRange} />} />
    <SummaryStrip tint={TINT.ads} title={tx('Yönetilen Reklam Bütçesi', 'Managed Ad Budget')}
      primary={{ label: tx('Kayıt sayısı', 'Entries'), value: rows ? visible.length : '—' }}
      items={[...totals].map(([currency, value]) => ({ label: currency, value: money(value, currency, false) }))} />
    <Card className="mb-3 flex flex-wrap items-center gap-2 p-3">
      <div className="relative min-w-40 flex-1">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} className={field + ' w-full pl-9'}
          aria-label={tx('Müşteri ara', 'Search customers')} placeholder={tx('Müşteri ara', 'Search customers')} />
      </div>
      <FilterSelect aria-label={tx('Müşteri', 'Customer')} className={field} value={company} onChange={value => setCompany(value)}>
        <option value="">{tx('Tüm müşteriler', 'All customers')}</option>
        {companies.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </FilterSelect>
      <FilterSelect aria-label={tx('Platform / Hizmet', 'Platform / Service')} className={field} value={service} onChange={value => setService(value)}>
        <option value="">{tx('Tüm platformlar', 'All platforms')}</option>
        {services.map(name => <option key={name}>{name}</option>)}
      </FilterSelect>
    </Card>
    {error && <Notice tone="red">{error}</Notice>}
    <Card className="overflow-x-auto">
      {rows === null ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty>
        : !visible.length ? <Empty>{tx('Bu filtreye uygun bütçe kaydı yok.', 'No budget entries match these filters.')}</Empty>
        : <table className="w-full min-w-[620px] text-sm">
          <THead tint={TINT.ads}>
            <SortTh k="period" sort={sort} onSort={toggle}>{tx('Dönem', 'Period')}</SortTh>
            <SortTh k="company" sort={sort} onSort={toggle} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
            <SortTh k="service" sort={sort} onSort={toggle} firstDir="asc">{tx('Platform / Hizmet', 'Platform / Service')}</SortTh>
            <SortTh k="spend" sort={sort} onSort={toggle} align="right">{tx('Reklam bütçesi', 'Ad budget')}</SortTh>
          </THead>
          <PagedRows key={JSON.stringify([from,to,company,service,query,sort])} columns={4} rows={sorted} render={row => (
            <tr key={row.id} className="border-t border-hairline">
              <td className="px-3 py-2">{monthLabel(row.period, lang)}</td>
              <td className="px-3 py-2"><Link className="font-semibold hover:text-brand" href={'/musteriler/' + row.subscription.company_id}>{row.subscription.company.name}</Link></td>
              <td className="px-3 py-2">{tn(row.subscription.service.name)}</td>
              <td className="px-3 py-2 text-right font-semibold tabular">{money(row.spend, row.spend_currency)}</td>
            </tr>
          )} />
        </table>}
    </Card>
  </>
}
