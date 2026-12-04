'use client'

import { useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Search } from 'lucide-react'
import { PagedRows } from '@/components/Pager'
import { PayrollMonthGrid } from '@/components/PayrollMonthGrid'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { Button, Card, Empty, Modal, Notice, PageHeader, SummaryStrip, THead, field } from '@/components/ui'
import { money, monthLabel, num, parseAmount, periodOf, TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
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
  const [archive, setArchive] = useState(false)

  return <>
    <PageHeader title={tx('Maaşlar', 'Payroll')}>
      <div className="flex gap-1 rounded-xl border border-line bg-white p-1">
        {([
          [false, tx('Aylık Giriş', 'Monthly Entry')],
          [true, tx('Maaş Arşivi', 'Payroll Archive')],
        ] as const).map(([value, label]) => <button key={label} type="button" aria-pressed={archive === value}
          className={`rounded-lg px-3 py-1.5 text-xs ${archive === value ? 'bg-brand text-white' : 'text-ink'}`}
          onClick={() => setArchive(value)}>{label}</button>)}
      </div>
    </PageHeader>
    <div hidden={archive}><PayrollMonthGrid /></div>
    {archive && <PayrollArchive />}
  </>
}

function PayrollArchive() {
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx } = useLang()
  const [year, setYear] = useState(yearNow)
  const [month, setMonth] = useState('')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<Payroll[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [editing, setEditing] = useState<Payroll | 'new' | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const { sort, toggle } = useSort<'period' | 'employee_name' | 'currency' | 'amount'>({ key: 'period', dir: 'desc' })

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
        const result = await supabase.from('payroll_records').select('*')
          .gte('period', `${year}-01-01`).lte('period', `${year}-12-01`)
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

  return <>
    <SummaryStrip tint={TINT.team} title={tx('Maaş toplamı', 'Salary total')}
      primary={{ label: tx('Kayıt sayısı', 'Records'), value: rows ? visible.length : '—' }}
      items={[...totals].map(([currency, amount]) => ({ label: currency, value: money(amount, currency) }))} />
    <div className="mb-3 flex flex-wrap gap-2">
      <select className={field} value={year} aria-label={tx('Yıl', 'Year')} onChange={event => {
        setRows(null); setError(''); setYear(Number(event.target.value))
      }}>{years.map(value => <option key={value}>{value}</option>)}</select>
      <select className={field} value={month} aria-label={tx('Ay', 'Month')} onChange={event => setMonth(event.target.value)}>
        <option value="">{tx('Tüm aylar', 'All months')}</option>
        {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map(value =>
          <option key={value} value={value}>{monthLabel(`${year}-${value}-01`, lang)}</option>)}
      </select>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" className={`${field} pl-9`} value={query} onChange={event => setQuery(event.target.value)}
          aria-label={tx('Personel ara', 'Search employees')} placeholder={tx('Personel ara', 'Search employees')} />
      </div>
      <Button onClick={() => setEditing('new')}><span className="inline-flex items-center gap-1.5"><Plus size={14} />{tx('Maaş Ekle', 'Add Salary')}</span></Button>
    </div>
    {error && <Notice tone="red">{error}</Notice>}
    <Card className="overflow-x-auto">
      {!rows ? !error && <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : visible.length === 0
        ? <Empty>{tx('Bu filtreye uygun maaş kaydı yok.', 'No payroll records match these filters.')}</Empty>
        : <table className="w-full min-w-[760px] text-sm">
          <THead tint={TINT.team}>
            <SortTh k="period" sort={sort} onSort={toggle}>{tx('Dönem', 'Period')}</SortTh>
            <SortTh k="employee_name" sort={sort} onSort={toggle} firstDir="asc">{tx('Personel', 'Employee')}</SortTh>
            <th className="px-3 py-2 text-center text-xs">{tx('SGK', 'Insurance')}</th>
            <SortTh k="currency" sort={sort} onSort={toggle} firstDir="asc">{tx('Para birimi', 'Currency')}</SortTh>
            <SortTh k="amount" sort={sort} onSort={toggle} align="right">{tx('Maaş toplamı', 'Salary total')}</SortTh>
            <th className="px-3 py-2 text-right text-xs">{tx('Banka / Elden', 'Bank / Cash')}</th>
            <th className="w-12" />
          </THead>
          <PagedRows columns={7} key={JSON.stringify([year, month, needle, sort])} rows={sortRows(visible, sort, (row, key) => key === 'employee_name' ? displayName(row) : row[key])} render={row => (
            <tr key={row.id} className="border-t border-hairline">
              <td className="whitespace-nowrap px-3 py-2">{monthLabel(row.period, lang)}</td>
              <td className="px-3 py-2">{displayName(row)}<p className="text-xs text-gray-600">{row.position}</p></td>
              <td className="px-3 py-2">{row.insured === null ? '—' : row.insured ? tx('Var', 'Yes') : tx('Yok', 'No')}</td>
              <td className="px-3 py-2">{row.currency}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular">{money(row.amount, row.currency)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right text-xs tabular text-gray-600">{[row.bank_amount, row.cash_amount].map(value => value == null ? '—' : money(value, row.currency)).join(' / ')}</td>
              <td className="px-3 py-2"><button type="button" className="rounded-lg p-1.5 text-muted hover:bg-brand-soft hover:text-brand"
                title={tx('Düzenle', 'Edit')} aria-label={tx('Maaşı düzenle', 'Edit salary')} onClick={() => setEditing(row)}><Pencil size={14} /></button></td>
            </tr>
          )} />
        </table>}
    </Card>
    {editing && <PayrollEditor record={editing === 'new' ? null : editing} members={members} onClose={() => setEditing(null)}
      onSaved={period => { setEditing(null); setYear(Number(period.slice(0, 4))); setMonth(period.slice(5, 7)); setError(''); setReload(value => value + 1) }} />}
  </>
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
        return setError(tx('Tutarları kontrol et. Banka ve elden toplamı maaşı aşamaz.', 'Check the amounts. Bank and cash combined cannot exceed the salary.'))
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
          ['cash', tx('Elden', 'Cash')],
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
