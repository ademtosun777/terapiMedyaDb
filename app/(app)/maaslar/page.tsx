'use client'

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { FilterSelect } from '@/components/FilterSelect'
import { useSearchParams } from 'next/navigation'
import { ChevronLeft, ChevronRight, Pencil, Plus, Search } from 'lucide-react'
import { PagedRows } from '@/components/Pager'
import { PayrollMonthGrid } from '@/components/PayrollMonthGrid'
import { PayrollStatements } from '@/components/PayrollStatements'
import { OutsourcePayroll } from '@/components/OutsourcePayroll'
import { DashboardArea } from '@/components/DashboardCharts'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { Button, Card, Empty, Modal, Notice, Stat, THead, field } from '@/components/ui'
import { payrollMoney, monthLabel, num, parseAmount, periodOf, TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { PAYROLL_HISTORY_START, payrollChartPoints } from '@/lib/payroll'
import { createClient } from '@/lib/supabase/client'

type Payroll = {
  id: number; team_member_id: number | null; employee_name: string; position: string | null; period: string
  currency: string; amount: number; insured: boolean | null; bank_amount: number | null
  cash_amount: number | null; bonus_amount: number | null; notes: string | null; source_year: number | null
}
type Member = { id: number; full_name: string }
const yearNow = Number(periodOf().slice(0, 4))
const years = Array.from({ length: Math.max(1, yearNow - 2022 + 1) }, (_, index) => yearNow - index)

export default function PayrollPage() {
  const { tx } = useLang()
  const [tab, setTab] = useState<'entry' | 'archive' | 'matrix' | 'statements' | 'outsource'>('entry')
  const [payrollRevision, setPayrollRevision] = useState(0)

  return <div className="payroll-page min-w-0">
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <div className="mr-2"><h1 className="text-xl leading-tight font-bold text-ink">{tx('Maaşlar', 'Payroll')}</h1>
        <p className="text-xs text-muted">{tx('Aylık maaş planı, ödemeler ve SGK.', 'Monthly payroll plan, payments and social security.')}</p></div>
      <div id="payroll-toolbar" className="contents" />
      <div className="ml-auto flex flex-wrap gap-1 rounded-xl border border-line bg-white p-1">
        {([
          ['entry', tx('Aylık Giriş', 'Monthly Entry')],
          ['archive', tx('Maaş Arşivi', 'Payroll Archive')],
          ['matrix', tx('Maaş Matrisi', 'Payroll Matrix')],
          ['statements', tx('Maaş Bordroları', 'Payroll Statements')],
          ['outsource', tx('Dış Kaynak İşleri', 'Outsource Work')],
        ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={tab === value}
          className={`rounded-lg px-3 py-1.5 text-xs ${tab === value ? 'bg-brand text-white' : 'text-ink'}`}
          onClick={() => setTab(value)}>{label}</button>)}
      </div>
    </div>
    <div hidden={tab !== 'entry'}><Suspense fallback={null}><MonthlyPayrollEntry revision={payrollRevision} toolbar={tab === 'entry'} /></Suspense></div>
    {tab === 'archive' && <PayrollArchive key="archive" />}
    {tab === 'matrix' && <PayrollArchive key="matrix" matrix />}
    {tab === 'statements' && <PayrollStatements />}
    {tab === 'outsource' && <OutsourcePayroll onOpenPayroll={() => setTab('entry')}
      onCostsChanged={() => setPayrollRevision(value => value + 1)} />}
  </div>
}

function MonthlyPayrollEntry({ revision, toolbar }: { revision: number; toolbar: boolean }) {
  const params = useSearchParams()
  const requestedPeriod = params.get('donem') ?? ''
  const requestedRecord = Number(params.get('kayit'))
  const currentMonth = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 7)
  const period = /^\d{4}-(0[1-9]|1[0-2])-01$/.test(requestedPeriod) ? requestedPeriod : `${currentMonth}-01`
  const record = Number.isSafeInteger(requestedRecord) && requestedRecord > 0 ? requestedRecord : null
  return <PayrollMonthGrid key={`${period}:${record}`} initialPeriod={period} initialRecord={record} outsourceRevision={revision} toolbar={toolbar} />
}

function PayrollArchive({ matrix = false }: { matrix?: boolean }) {
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx } = useLang()
  const [year, setYear] = useState(matrix ? String(yearNow) : '')
  const [month, setMonth] = useState('')
  const [query, setQuery] = useState('')
  const [chartCurrency, setChartCurrency] = useState('TRY')
  const [rows, setRows] = useState<Payroll[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [editing, setEditing] = useState<Payroll | 'new' | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const { sort, toggle } = useSort<'period' | 'employee_name' | 'insured' | 'amount' | 'bank_amount' | 'cash_amount'>({ key: 'period', dir: 'desc' })

  useEffect(() => {
    supabase.from('team_members').select('id, full_name, payroll_name').eq('payroll_enabled', true).is('payroll_alias_of', null).order('full_name').then(result => {
      if (result.data) setMembers(result.data.map(row => ({ id: row.id, full_name: row.payroll_name ?? row.full_name })))
    })
  }, [supabase])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const records: Payroll[] = []
      const batch = 500
      for (let offset = 0; !controller.signal.aborted; offset += batch) {
        const request = supabase.from('payroll_records').select('*')
          .gte('period', !year || year === '2022' ? PAYROLL_HISTORY_START : `${year}-01-01`)
        if (year) request.lte('period', `${year}-12-01`)
        const result = await request
          .order('period', { ascending: false }).order('id', { ascending: false })
          .range(offset, offset + batch - 1).abortSignal(controller.signal)
        if (controller.signal.aborted) return
        if (result.error) { setError(result.error.message); return }
        records.push(...result.data)
        if (result.data.length < batch) { setRows(records); return }
      }
    }
    void load()
    return () => controller.abort()
  }, [year, reload, supabase])

  const needle = query.toLocaleLowerCase('tr').trim()
  const memberNames = new Map(members.map(member => [member.id, member.full_name]))
  const displayName = (row: Payroll) => memberNames.get(row.team_member_id ?? 0) ?? row.employee_name
  const visible = (rows ?? []).filter(row => (!month || row.period.slice(5, 7) === month)
    && (!needle || `${displayName(row)} ${row.position ?? ''}`.toLocaleLowerCase('tr').includes(needle)))
  const totals = new Map<string, number>()
  for (const row of visible) totals.set(row.currency, (totals.get(row.currency) ?? 0) + Number(row.amount))
  const displayedCurrency = totals.has(chartCurrency) ? chartCurrency : totals.keys().next().value ?? 'TRY'
  const monthly = new Map<string, number>()
  for (const row of visible) {
    if (row.currency === displayedCurrency) monthly.set(row.period, (monthly.get(row.period) ?? 0) + Number(row.amount))
  }
  const personnel = new Set(visible.map(row => row.team_member_id ?? row.employee_name)).size
  const insured = new Set(visible.filter(row => row.insured).map(row => row.team_member_id ?? row.employee_name)).size
  const chartStart = year && month ? `${year}-${month}-01`
    : !year || year === '2022' ? PAYROLL_HISTORY_START : `${year}-01-01`
  const chartEnd = year && month ? chartStart : year && year !== String(yearNow)
    ? `${year}-12-01` : [periodOf(), ...monthly.keys()].sort().at(-1) ?? periodOf()
  function changeYear(value: string) {
    setRows(null); setError(''); setYear(value); setMonth('')
  }

  return <>
    <div className="bg-white rounded-2xl border border-line p-3 mb-3 flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        {matrix && <button type="button" disabled={Number(year) <= 2022} aria-label={tx('Önceki yıl', 'Previous year')}
          className="grid size-8 place-items-center rounded-lg bg-brand-soft text-[#854823] hover:bg-[#fae2d4] disabled:opacity-40"
          onClick={() => changeYear(String(Number(year) - 1))}><ChevronLeft size={16} aria-hidden="true" /></button>}
        <FilterSelect className={field} value={year} aria-label={tx('Yıl', 'Year')} onChange={value => changeYear(value)}>
          {!matrix && <option value="">{tx('Tüm Zamanlar', 'All Time')}</option>}
          {years.map(value => <option key={value}>{value}</option>)}
        </FilterSelect>
        {matrix && <button type="button" disabled={Number(year) >= yearNow} aria-label={tx('Sonraki yıl', 'Next year')}
          className="grid size-8 place-items-center rounded-lg bg-brand-soft text-[#854823] hover:bg-[#fae2d4] disabled:opacity-40"
          onClick={() => changeYear(String(Number(year) + 1))}><ChevronRight size={16} aria-hidden="true" /></button>}
      </div>
      {!matrix && year && <FilterSelect className={field} value={month} aria-label={tx('Ay', 'Month')} onChange={value => setMonth(value)}>
        <option value="">{tx('Tüm aylar', 'All months')}</option>
        {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).filter(value => year !== '2022' || value >= '06').map(value =>
          <option key={value} value={value}>{monthLabel(`${year}-${value}-01`, lang)}</option>)}
      </FilterSelect>}
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" autoComplete="off" className={`${field} pl-9`} value={query} onChange={event => setQuery(event.target.value)}
          aria-label={tx('Personel ara', 'Search employees')} placeholder={tx('Personel ara', 'Search employees')} />
      </div>
      {!matrix && <Button onClick={() => setEditing('new')}><span className="inline-flex items-center gap-1.5"><Plus size={14} />{tx('Maaş Ekle', 'Add Salary')}</span></Button>}
    </div>
    {matrix ? <>
      {error && <Notice tone="red">{error}</Notice>}
      {!error && (rows ? <PayrollMatrix rows={visible} year={year} displayName={displayName} query={needle} />
        : <Card><Empty>{tx('Yükleniyor…', 'Loading…')}</Empty></Card>)}
    </> : <>
    <div className="mb-4 space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Stat label={tx('Maaş toplamı', 'Salary total')} value={[...totals].map(([currency, amount]) => <span key={currency} className="block">{payrollMoney(amount, currency)}</span>)} tint="color-mix(in srgb, #f3effa var(--tm), transparent)" />
        <Stat label={tx('Personel sayısı', 'Employees')} value={rows ? personnel : '—'} tint="color-mix(in srgb, #eef5fa var(--tm), transparent)" />
        <Stat label={tx('SGK’lı personel', 'Insured employees')} value={rows ? insured : '—'} tint="color-mix(in srgb, #eef6ee var(--tm), transparent)" />
        <Stat label={tx('Kayıt sayısı', 'Records')} value={rows ? visible.length : '—'} tint="color-mix(in srgb, #fdf1ec var(--tm), transparent)" />
      </div>
      <div className="relative">
        {totals.size > 1 && <select className={`mb-1 ${field}`} value={displayedCurrency}
          aria-label={tx('Grafik para birimi', 'Chart currency')} onChange={event => setChartCurrency(event.target.value)}>
          {[...totals.keys()].map(code => <option key={code}>{code}</option>)}
        </select>}
        <DashboardArea compact title={tx('Aylık maaş toplamları', 'Monthly salary totals')} color="color-mix(in srgb, #9479C2 var(--im), #fff)" currency={displayedCurrency}
          points={monthly.size ? payrollChartPoints(chartStart, chartEnd, monthly) : []} />
      </div>
    </div>
    {error && <Notice tone="red">{error}</Notice>}
    <Card className="overflow-x-auto">
      {!rows ? !error && <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : visible.length === 0
        ? <Empty>{tx('Bu filtreye uygun maaş kaydı yok.', 'No payroll records match these filters.')}</Empty>
        : <table className="w-full min-w-[760px] text-sm">
          <THead tint={TINT.team}>
            <SortTh k="period" sort={sort} onSort={toggle}>{tx('Dönem', 'Period')}</SortTh>
            <SortTh k="employee_name" sort={sort} onSort={toggle} firstDir="asc">{tx('Personel', 'Employee')}</SortTh>
            <SortTh k="insured" sort={sort} onSort={toggle} align="center">{tx('SGK', 'Insurance')}</SortTh>
            <SortTh k="amount" sort={sort} onSort={toggle} align="right">{tx('Maaş toplamı', 'Salary total')}</SortTh>
            <SortTh k="bank_amount" sort={sort} onSort={toggle} align="right">{tx('Banka', 'Bank')}</SortTh>
            <SortTh k="cash_amount" sort={sort} onSort={toggle} align="right">{tx('Nakit Ödeme', 'Cash payment')}</SortTh>
            <th className="w-12" />
          </THead>
          <PagedRows columns={7} key={JSON.stringify([year, month, needle, sort])} rows={sortRows(visible, sort, (row, key) => key === 'employee_name' ? displayName(row) : row[key])} render={row => (
            <tr key={row.id} className="border-t border-hairline">
              <td className="whitespace-nowrap px-3 py-2">{monthLabel(row.period, lang)}</td>
              <td className="px-3 py-2">{displayName(row)}<p className="text-xs text-gray-600">{row.position}</p></td>
              <td className="px-3 py-2 text-center">
                {row.insured === null ? <span className="text-xs text-muted">{tx('Belirtilmemiş', 'Unspecified')}</span> :
                  <span className="inline-flex items-center gap-1.5 text-xs">
                    <span aria-hidden="true" className={`size-2 rounded-full ${row.insured ? 'bg-emerald-500' : 'bg-red-500'}`} />
                    {row.insured ? tx('Var', 'Yes') : tx('Yok', 'No')}
                  </span>}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular">{payrollMoney(row.amount, row.currency)}</td>
              {(['bank_amount', 'cash_amount'] as const).map(key => <td key={key} className="whitespace-nowrap px-3 py-2 text-right tabular">
                {row[key] == null ? <span className="text-muted">—</span> : payrollMoney(row[key], row.currency)}
              </td>)}
              <td className="px-3 py-2"><button type="button" className="rounded-lg p-1.5 text-muted hover:bg-brand-soft hover:text-brand"
                title={tx('Düzenle', 'Edit')} aria-label={tx('Maaşı düzenle', 'Edit salary')} onClick={() => setEditing(row)}><Pencil size={14} /></button></td>
            </tr>
          )} />
        </table>}
    </Card>
    {editing && <PayrollEditor record={editing === 'new' ? null : editing} members={members} onClose={() => setEditing(null)}
      onSaved={() => { setEditing(null); setError(''); setReload(value => value + 1) }} />}
    </>}
  </>
}

function PayrollMatrix({ rows, year, displayName, query }: {
  rows: Payroll[]; year: string; displayName: (row: Payroll) => string; query: string
}) {
  const { lang, tx } = useLang()
  const { sort, toggle } = useSort<'name'>({ key: 'name', dir: 'asc' })
  const scrollArea = useRef<HTMLDivElement>(null)
  const shortMonth = new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { month: 'short', timeZone: 'UTC' })
  const months = payrollChartPoints(year === '2022' ? PAYROLL_HISTORY_START : `${year}-01-01`, `${year}-12-01`, new Map())
  const people = new Map<number | string, { id: number | string; name: string; periods: Map<string, Payroll[]> }>()
  for (const row of rows) {
    const id = row.team_member_id ?? row.employee_name
    const person = people.get(id) ?? { id, name: displayName(row), periods: new Map<string, Payroll[]>() }
    const records = person.periods.get(row.period) ?? []
    records.push(row)
    person.periods.set(row.period, records)
    people.set(id, person)
  }
  if (!people.size) return <Card><Empty>{tx('Bu filtreye uygun maaş kaydı yok.', 'No payroll records match these filters.')}</Empty></Card>

  function scrollMonths(direction: number) {
    const area = scrollArea.current
    if (area) area.scrollBy({ left: direction * Math.max(160, area.clientWidth / 2), behavior: 'smooth' })
  }

  return <Card className="min-w-0 max-w-full">
    <div className="flex items-center justify-between gap-2 border-b border-line px-2 py-1.5 text-xs">
      <span className="tabular text-gray-600">{year}</span>
      <div className="flex gap-1">
        <button type="button" aria-label={tx('Ayları sola kaydır', 'Scroll months left')} onClick={() => scrollMonths(-1)}
          className="grid size-7 place-items-center rounded-lg bg-brand-soft text-[#854823] hover:bg-[#fae2d4]"><ChevronLeft size={15} aria-hidden="true" /></button>
        <button type="button" aria-label={tx('Ayları sağa kaydır', 'Scroll months right')} onClick={() => scrollMonths(1)}
          className="grid size-7 place-items-center rounded-lg bg-brand-soft text-[#854823] hover:bg-[#fae2d4]"><ChevronRight size={15} aria-hidden="true" /></button>
      </div>
    </div>
    <div ref={scrollArea} role="region" aria-label={tx('Maaş Matrisi', 'Payroll Matrix')} tabIndex={0}
      className="w-full max-w-full overflow-x-auto overscroll-x-contain rounded-b-2xl focus-visible:outline-2 focus-visible:outline-brand">
    <table className="w-max min-w-full text-xs">
      <THead tint={TINT.team}>
        <SortTh k="name" sort={sort} onSort={toggle} className="sticky left-0 z-10 min-w-28 bg-[#fdf1ec] px-2 py-1.5 text-left">{tx('Personel', 'Employee')}</SortTh>
        {months.map(({ period }) => <th key={period} scope="col" title={monthLabel(period, lang)}
          className="min-w-[4.5rem] whitespace-nowrap px-2 py-1.5 text-right">{shortMonth.format(new Date(period))}</th>)}
      </THead>
      <PagedRows columns={months.length + 1} key={JSON.stringify([year, query, sort])}
        rows={sortRows([...people.values()], sort, person => person.name)} render={person => <tr key={person.id} className="border-t border-hairline align-top">
          <th scope="row" className="sticky left-0 z-10 bg-white px-2 py-1.5 text-left font-medium">
            <span className="block max-w-36 truncate" title={person.name}>{person.name}</span>
          </th>
          {months.map(({ period }) => <td key={period} className="border-l border-hairline px-2 py-1.5 text-right tabular">
            {person.periods.get(period)?.map(record => <p key={record.id} className="whitespace-nowrap">
              {payrollMoney(record.amount, record.currency)}
            </p>) ?? <span className="text-muted">—</span>}
          </td>)}
        </tr>} />
    </table>
    </div>
  </Card>
}

function PayrollEditor({ record, members, onClose, onSaved }: {
  record: Payroll | null; members: Member[]; onClose: () => void; onSaved: (period: string) => void
}) {
  const { tx } = useLang()
  const display = (value: number | null | undefined) => value == null ? '' : num(value)
  const [member, setMember] = useState(record?.team_member_id ? String(record.team_member_id) : '')
  const [name, setName] = useState(record?.employee_name ?? '')
  const [period, setPeriod] = useState((record?.period ?? periodOf()).slice(0, 7))
  const [currency, setCurrency] = useState(record?.currency ?? 'TRY')
  const [insured, setInsured] = useState(record?.insured == null ? '' : String(record.insured))
  const [values, setValues] = useState({ amount: display(record?.amount), bank: display(record?.bank_amount), cash: display(record?.cash_amount) })
  const [notes, setNotes] = useState(record?.notes ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const selected = members.find(row => String(row.id) === member)

  return <Modal title={record ? tx('Maaş kaydını düzenle', 'Edit salary record') : tx('Maaş kaydı ekle', 'Add salary record')}
    onClose={() => { if (!busy) onClose() }}>
    <form className="space-y-3" onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      const amount = parseAmount(values.amount)
      const portionInputs = [values.bank, values.cash]
      const portions = portionInputs.map(value => value.trim() ? parseAmount(value) : null)
      const [bank, cash] = portions
      if (!amount || !Number.isFinite(amount) || amount <= 0 || portions.some((value, index) =>
        portionInputs[index].trim() && (value === null || !Number.isFinite(value) || value < 0))
        || Math.round(((bank ?? 0) + (cash ?? 0)) * 100) > Math.round(amount * 100)) {
        return setError(tx('Tutarları kontrol et. Banka ve nakit toplamı maaşı aşamaz.', 'Check the amounts. Bank and cash combined cannot exceed the salary.'))
      }
      const row = {
        team_member_id: selected?.id ?? null, employee_name: name.trim(),
        period: `${period}-01`, currency, amount, insured: insured ? insured === 'true' : null,
        bank_amount: bank, cash_amount: cash, notes: notes.trim() || null
      }
      if (!row.employee_name || !/^\d{4}-\d{2}-01$/.test(row.period)) {
        return setError(tx('Personel ve dönem girin.', 'Enter an employee and period.'))
      }
      setBusy(true); setError('')
      const table = createClient().from('payroll_records')
      const result = record ? await table.update(row).eq('id', record.id).select('id').single() : await table.insert(row)
      setBusy(false)
      if (result.error) { setError(result.error.message); return }
      onSaved(row.period)
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">{tx('Ekip üyesi', 'Team member')}
          <select className={field} value={member} disabled={busy} onChange={event => {
            setMember(event.target.value)
            const row = members.find(person => String(person.id) === event.target.value)
            if (row) setName(row.full_name)
          }}>
            <option value="">{tx('Seçin', 'Choose')}</option>
            {members.map(row => <option key={row.id} value={row.id}>{row.full_name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">{tx('Personel adı', 'Employee name')}
          <input className={field} value={name} required disabled={busy} onChange={event => setName(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">{tx('Dönem', 'Period')}
          <input type="month" className={field} value={period} required disabled={busy || record?.source_year != null} onChange={event => setPeriod(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">{tx('SGK', 'Insurance')}
          <select className={field} value={insured} disabled={busy} onChange={event => setInsured(event.target.value)}>
            <option value="">{tx('Belirtilmemiş', 'Unspecified')}</option><option value="true">{tx('Var', 'Yes')}</option><option value="false">{tx('Yok', 'No')}</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">{tx('Para birimi', 'Currency')}
          <select className={field} value={currency} disabled={busy} onChange={event => setCurrency(event.target.value)}>
            {['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF'].map(code => <option key={code}>{code}</option>)}
          </select>
        </label>
        {([
          ['amount', tx('Toplam maaş', 'Total salary')], ['bank', tx('Banka', 'Bank')],
          ['cash', tx('Nakit Ödeme', 'Cash payment')],
        ] as const).map(([key, label]) => <label className="grid gap-1 text-sm" key={key}>{label}
          <input className={field} inputMode="decimal" value={values[key]} required={key === 'amount'} disabled={busy}
            onChange={event => setValues(previous => ({ ...previous, [key]: event.target.value }))} />
        </label>)}
      </div>
      <label className="grid gap-1 text-sm">{tx('Not', 'Note')}
        <input className={field} value={notes} disabled={busy} onChange={event => setNotes(event.target.value)} />
      </label>
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button type="submit" disabled={busy}>{tx('Kaydet', 'Save')}</Button>
      </div>
    </form>
  </Modal>
}
