'use client'

import { useEffect, useMemo, useState } from 'react'
import { PayrollEmployeeCard } from '@/components/PayrollEmployeeCard'
import { PayrollPaymentDialog } from '@/components/PayrollPaymentDialog'
import { Badge, Button, Card, Empty, Modal, Notice, PeriodPicker, THead, field, th } from '@/components/ui'
import { Trash2 } from 'lucide-react'
import { money, monthLabel, num, parseAmount, periodOf, shiftPeriod, TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { PAYROLL_PAYMENT_FIELDS, payrollComponents, payrollRemaining, payrollTarget, roundMoney, type Component, type Payroll, type PayrollPayment } from '@/lib/payroll'
import { createClient } from '@/lib/supabase/client'

type Member = { id: number; full_name: string; payroll_name: string | null; active: boolean; start_date: string | null; end_date: string | null }
type Payment = PayrollPayment & { payroll_id: number }
type Row = { key: string; name: string; member: number | null; current: Payroll | null; history: Payroll[]; preference?: Payroll; active: boolean }
type Draft = { amount: string; currency: string; insured: string; method: string; official: string; cash: string; sgk: string }
type SharedAmounts = { official_amount: number; sgk_cost: number }
type PaymentRequest = { row: Payroll; component: Component; label: string; remaining: number; previousAccount?: number }
const amountText = (value: number | null | undefined) => value == null ? '' : num(Number(value))
const cell = 'h-7 rounded-md border border-line bg-white px-1.5 text-xs focus:border-brand focus:outline-none'

function initial(row: Row, previousMonth: string, defaults: SharedAmounts): Draft {
  const record = row.current ?? row.history.find(item => item.period === previousMonth)
  const plan = row.current?.payment_method ? row.current : row.preference
  const insured = row.current?.insured ?? plan?.insured ?? record?.insured
  const useDefault = row.active && (!row.current || row.current.currency === 'TRY')
  return {
    currency: row.current?.currency ?? 'TRY', amount: record?.currency === 'TRY' || row.current ? amountText(record?.amount) : '',
    insured: String(insured === true), method: plan?.payment_method === 'mixed' && !insured ? '' : plan?.payment_method ?? '',
    official: amountText(row.current?.payment_method ? row.current.official_amount
      : useDefault && defaults.official_amount > 0 ? defaults.official_amount : plan?.official_amount),
    cash: amountText(plan?.cash_amount),
    sgk: amountText(row.current?.payment_method ? row.current.sgk_cost
      : useDefault && defaults.sgk_cost > 0 ? defaults.sgk_cost : plan?.sgk_cost),
  }
}

function calculate(draft: Draft) {
  const insured = draft.insured === 'true'
  const amount = parseAmount(draft.amount)
  const official = insured ? parseAmount(draft.official) : 0
  const cashPart = draft.method === 'mixed' && insured ? parseAmount(draft.cash) : 0
  const sgk = insured ? parseAmount(draft.sgk || '0') : 0
  const values = [amount, official, cashPart, sgk]
  const total = roundMoney(Number(amount))
  const officialAmount = roundMoney(Number(official))
  const left = roundMoney(total - officialAmount)
  const cash = draft.method === 'cash' ? left : roundMoney(Number(cashPart))
  const valid = !!draft.method && !!draft.insured && (insured || draft.method !== 'mixed')
    && values.every(value => value != null && Number.isFinite(value) && value >= 0 && value <= 999_999_999_999.99)
    && total > 0 && cash >= 0 && cash <= left
  return { valid, amount: total, official_amount: officialAmount, bank_amount: roundMoney(total - cash),
    cash_amount: cash, sgk_cost: roundMoney(Number(sgk)) }
}

function matchingHistory(item: Payroll, record: Payroll) {
  return record.team_member_id !== null
    ? item.team_member_id === record.team_member_id
    : item.team_member_id === null && item.employee_name === record.employee_name
}

export function PayrollMonthGrid() {
  const { tx, lang } = useLang()
  const { me } = useMe()
  const supabase = useMemo(() => createClient(), [])
  const [period, setPeriod] = useState(() => periodOf(new Date(), -1))
  const [loaded, setLoaded] = useState<{ period: string; rows: Row[]; payments: Payment[] } | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [employee, setEmployee] = useState<Row | null>(null)
  const [payment, setPayment] = useState<PaymentRequest | null>(null)
  const [confirm, setConfirm] = useState<{ row: Payroll; reverse?: { component: Component; latest: number } } | null>(null)
  const [defaults, setDefaults] = useState<SharedAmounts>({ official_amount: 0, sgk_cost: 0 })
  const [officialInput, setOfficialInput] = useState('')
  const [sgkInput, setSgkInput] = useState('')
  const months = Array.from({ length: 3 }, (_, index) => shiftPeriod(period, index - 3))
  const previousMonth = months[2]
  const rows = loaded?.period === period ? loaded.rows : null
  const changed = (rows ?? []).filter(row => drafts[row.key])
  const visible = (rows ?? []).filter(row => row.name.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr').trim()))
  const totals = new Map<string, { salary: number; sgk: number }>()
  for (const row of rows ?? []) {
    const draft = drafts[row.key]
    const computed = draft && calculate(draft)
    const salary = computed?.valid ? computed.amount : Number(row.current?.amount ?? 0)
    const sgk = computed?.valid ? computed.sgk_cost : Number(row.current?.sgk_cost ?? 0)
    if (salary || sgk) {
      const currency = computed?.valid ? draft.currency : row.current?.currency ?? 'TRY'
      const line = totals.get(currency) ?? { salary: 0, sgk: 0 }
      totals.set(currency, { salary: line.salary + salary, sgk: line.sgk + sgk })
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const [team, records, settings, preferences] = await Promise.all([
        supabase.from('team_members').select('id,full_name,payroll_name,active,start_date,end_date')
          .eq('payroll_enabled', true).is('payroll_alias_of', null).abortSignal(controller.signal),
        supabase.from('payroll_records').select('*').gte('period', shiftPeriod(period, -3)).lte('period', period)
          .order('period', { ascending: false }).abortSignal(controller.signal),
        supabase.from('payroll_settings').select('official_amount,sgk_cost').eq('id', 1).abortSignal(controller.signal).single(),
        supabase.rpc('payroll_previous_preferences', { p_period: period }).abortSignal(controller.signal),
      ])
      if (controller.signal.aborted) return
      const failure = team.error ?? records.error ?? settings.error ?? preferences.error
      if (failure) { setError(failure.message); return }
      const entries = records.data as Payroll[]
      const current = entries.filter(record => record.period === period)
      const former = entries.filter(record => record.period < period)
      const linked = new Set(current.map(record => record.team_member_id))
      const nextPeriod = shiftPeriod(period, 1)
      const displayNames = new Map((team.data as Member[]).map(member => [member.id, member.payroll_name ?? member.full_name]))
      const activeTeam = new Set((team.data as Member[]).filter(member => member.active).map(member => member.id))
      const previousPlans = new Map((preferences.data as Payroll[]).map(record => [record.team_member_id, record]))
      const next: Row[] = current.map(record => ({
        key: 'record-' + record.id, name: displayNames.get(record.team_member_id ?? 0) ?? record.employee_name, member: record.team_member_id,
        current: record, history: former.filter(item => matchingHistory(item, record)), active: activeTeam.has(record.team_member_id ?? 0),
        preference: previousPlans.get(record.team_member_id),
      }))
      for (const member of team.data as Member[]) {
        if (linked.has(member.id) || (!member.active && !member.end_date) ||
          (member.start_date && member.start_date >= nextPeriod) || (member.end_date && member.end_date < period)) continue
        next.push({ key: 'team-' + member.id, name: member.payroll_name ?? member.full_name, member: member.id, current: null,
          history: former.filter(item => item.team_member_id === member.id), active: member.active, preference: previousPlans.get(member.id) })
      }
      const ids = [...new Set([...entries.filter(item => item.payment_method), ...previousPlans.values()].map(item => item.id))]
      const payments = ids.length ? await supabase.from('payroll_payments').select('payroll_id,' + PAYROLL_PAYMENT_FIELDS)
        .in('payroll_id', ids).order('id', { ascending: false }).abortSignal(controller.signal) : { data: [], error: null }
      if (controller.signal.aborted) return
      if (payments.error) { setError(payments.error.message); return }
      next.sort((a, b) => a.name.localeCompare(b.name, 'tr'))
      setError('')
      const defaultOfficial = Number(settings.data?.official_amount ?? 0)
      const defaultSgk = Number(settings.data?.sgk_cost ?? 0)
      setDefaults({ official_amount: defaultOfficial, sgk_cost: defaultSgk })
      setOfficialInput(amountText(defaultOfficial || null))
      setSgkInput(amountText(defaultSgk || null))
      setLoaded({ period, rows: next, payments: payments.data as unknown as Payment[] })
    }
    void load()
    return () => controller.abort()
  }, [period, reload, supabase])

  function setCell(row: Row, key: keyof Draft, value: string) {
    setMessage('')
    setDrafts(current => {
      const next = { ...(current[row.key] ?? initial(row, previousMonth, defaults)), [key]: value }
      if (key === 'insured' && value === 'false' && next.method === 'mixed') next.method = ''
      return { ...current, [row.key]: next }
    })
  }

  function refresh() {
    setLoaded(null)
    setReload(value => value + 1)
  }

  async function applyDefault(key: keyof SharedAmounts) {
    const official = key === 'official_amount'
    const amount = parseAmount(official ? officialInput : sgkInput)
    if (amount == null || !Number.isFinite(amount) || amount < 0 || amount > 999_999_999_999.99) {
      setError(tx('Geçerli bir tutar girin.', 'Enter a valid amount.'))
      return
    }
    setBusy(true); setError('')
    const result = await supabase.from('payroll_settings').update({ [key]: roundMoney(amount) }).eq('id', 1)
    setBusy(false)
    if (result.error) { setError(result.error.message); return }
    setDefaults(current => ({ ...current, [key]: roundMoney(amount) }))
    setDrafts(current => {
      const next = { ...current }
      for (const row of rows ?? []) {
        const draft = current[row.key] ?? initial(row, previousMonth, defaults)
        const component = official ? 'official' : 'sgk'
        const paid = loaded?.payments.some(item => item.payroll_id === row.current?.id && item.component === component)
        const field = official ? 'official' : 'sgk'
        if (row.active && draft.currency === 'TRY' && draft.insured === 'true' && !paid && (row.current?.payment_method || current[row.key]) && draft[field] !== num(amount)) {
          next[row.key] = { ...draft, [field]: num(roundMoney(amount)) }
        }
      }
      return next
    })
    setMessage(official ? tx('Şirket havale önerisi kaydedildi.', 'Company transfer suggestion saved.')
      : tx('SGK primi önerisi kaydedildi.', 'Social security contribution suggestion saved.'))
  }

  async function save() {
    if (busy || changed.length === 0) return
    const entries = changed.map(row => {
      const draft = drafts[row.key]
      const { valid, ...plan } = calculate(draft)
      return { valid, name: row.name, payload: {
        ...plan, id: row.current?.id ?? null, team_member_id: row.member, currency: draft.currency,
        bonus_amount: row.current?.bonus_amount ?? null,
        insured: draft.insured === 'true', payment_method: draft.method, original: row.current,
      } }
    })
    const invalid = entries.find(entry => !entry.valid)
    if (invalid) {
      setError(tx(`${invalid.name}: SGK durumunu, ödeme şeklini ve tutarları kontrol edin.`, `${invalid.name}: check insurance, payment method and amounts.`))
      return
    }
    setBusy(true); setError('')
    const result = await supabase.rpc('save_payroll_month', { p_period: period, p_rows: entries.map(entry => entry.payload) })
    setBusy(false)
    if (result.error) { setError(result.error.message); return }
    setDrafts({})
    refresh()
    setMessage(tx(`${result.data} maaş planı kaydedildi.`, `${result.data} payroll plans saved.`))
  }

  const proposals = visible.filter(row => !row.current && !drafts[row.key] && calculate(initial(row, previousMonth, defaults)).valid)
  const columnLabels = [
    `${tx('Maaş', 'Salary')} - ${monthLabel(period, lang)}`, 'SGK', tx('Kalanın ödeme şekli', 'Remaining payment method'), tx('Şirket Havale', 'Company transfer'),
    tx('Elden', 'Cash'), tx('SGK masrafı', 'Social security cost'), tx('Ödeme planı', 'Payment plan'),
  ]

  return <>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <fieldset disabled={busy || changed.length > 0} className="disabled:opacity-50">
        <PeriodPicker value={period} onChange={value => { setPeriod(value); setError(''); setMessage('') }} />
      </fieldset>
      <input type="search" className={field} value={query} onChange={event => setQuery(event.target.value)}
        aria-label={tx('Personel ara', 'Search employees')} placeholder={tx('Personel ara', 'Search employees')} />
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="flex items-center gap-1.5 text-xs text-gray-600">{tx('Şirket Havale', 'Company transfer')}
          <input className={`${cell} w-[5.5rem] text-right tabular`} inputMode="decimal" value={officialInput}
            placeholder="0 ₺" disabled={busy} onChange={event => setOfficialInput(event.target.value)} />
        </label>
        <button type="button" className="px-2 text-xs text-brand hover:underline disabled:opacity-50"
          disabled={busy || !officialInput.trim()} onClick={() => applyDefault('official_amount')}>{tx('Uygula', 'Apply')}</button>
        <label className="ml-2 flex items-center gap-1.5 text-xs text-gray-600">{tx('SGK Primi', 'Social security contribution')}
          <input className={`${cell} w-[5.5rem] text-right tabular`} inputMode="decimal" value={sgkInput}
            placeholder="0 ₺" disabled={busy} onChange={event => setSgkInput(event.target.value)} />
        </label>
        <button type="button" className="px-2 text-xs text-brand hover:underline disabled:opacity-50"
          disabled={busy || !sgkInput.trim()} onClick={() => applyDefault('sgk_cost')}>{tx('Uygula', 'Apply')}</button>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {proposals.length > 0 && <Button variant="ghost" disabled={busy} onClick={() => setDrafts(current =>
          ({ ...current, ...Object.fromEntries(proposals.map(row => [row.key, initial(row, previousMonth, defaults)])) }))}>
          {tx(`Görünen önerileri kullan (${proposals.length})`, `Use visible suggestions (${proposals.length})`)}
        </Button>}
        {changed.length > 0 && <Button variant="ghost" disabled={busy}
          onClick={() => { setDrafts({}); setError(''); refresh() }}>{tx('Vazgeç', 'Discard')}</Button>}
        <Button disabled={busy || changed.length === 0} onClick={save}>{busy ? tx('Kaydediliyor…', 'Saving…')
          : tx(`Planları Kaydet (${changed.length})`, `Save Plans (${changed.length})`)}</Button>
      </div>
    </div>
    <div className="mb-3 flex flex-wrap justify-between gap-2 text-xs text-gray-600">
      {[...totals].map(([currency, value]) => <p key={currency}>
        {tx('Maaş', 'Salary')} <strong>{money(value.salary, currency)}</strong> · SGK <strong>{money(value.sgk, currency)}</strong>
      </p>)}
    </div>
    {message && <div className="mb-2"><Notice tone="green">{message}</Notice></div>}
    {error && <div className="mb-2"><Notice tone="red">{error}</Notice></div>}
    <Card className="overflow-x-auto">
      {!rows ? !error && <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : !visible.length
        ? <Empty>{tx('Personel bulunamadı.', 'No employees found.')}</Empty>
        : <table className="w-full min-w-[1030px] text-xs">
          <THead tint={TINT.team}>
            <th className={`${th} sticky left-0 z-10 bg-[#fdf1ec]`}>{tx('Personel', 'Employee')}</th>
            {months.map(month => <th key={month} className={`${th} whitespace-nowrap px-2`} title={monthLabel(month, lang)}>
              {new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { timeZone: 'UTC', month: 'short', year: '2-digit' }).format(new Date(month))}
            </th>)}
            {columnLabels.map(label => <th key={label} className={label === 'SGK' ? 'px-3 py-2.5 text-center text-xs' : th}>{label}</th>)}
          </THead>
          <tbody>{visible.map(row => {
            const draft = drafts[row.key] ?? initial(row, previousMonth, defaults)
            const current = row.current
            const computed = calculate(draft)
            const insured = draft.insured === 'true'
            const payments = loaded?.payments.filter(item => item.payroll_id === current?.id) ?? []
            const fullyPaid = (record: Payroll, paymentRows: Payment[]) => !!record.payment_method
              && payrollComponents.every(([component]) => payrollRemaining(record, component, paymentRows) === 0)
            const paidRow = !!current && fullyPaid(current, payments)
            return <tr key={row.key} className={`border-t border-hairline ${drafts[row.key] ? 'bg-brand-soft/50' : paidRow ? 'bg-emerald-50/60' : ''}`}>
              <td className={`sticky left-0 z-10 min-w-32 px-2 py-1.5 ${drafts[row.key] ? 'bg-brand-soft' : paidRow ? 'bg-emerald-50' : 'bg-white'}`}>
                <button type="button" className="text-left hover:text-brand hover:underline" onClick={() => setEmployee(row)}>{row.name}</button>
                {!current && draft.amount && <p className="text-[11px] text-gray-600">{tx('Geçen ayın önerisi', 'Prior month suggestion')}</p>}
              </td>
              {months.map(month => {
                const records = row.history.filter(item => item.period === month)
                const paid = records.length > 0 && records.every(item => item.payment_method
                  ? fullyPaid(item, loaded?.payments.filter(payment => payment.payroll_id === item.id) ?? [])
                  : item.source_year != null)
                return <td key={month} title={paid ? tx('Ödendi', 'Paid') : undefined}
                  className={`whitespace-nowrap px-2 py-2 text-xs tabular ${paid ? 'bg-emerald-50 text-emerald-800' : 'text-gray-600'}`}>
                  {records.map(item => money(item.amount, item.currency)).join(' · ') || '—'}
                </td>
              })}
              <td className="px-2 py-1"><div className="flex items-center gap-1">
                <input className={`${cell} w-[5.25rem] text-right tabular`} inputMode="decimal" value={draft.amount} disabled={busy}
                  aria-label={`${row.name} · ${tx('Maaş', 'Salary')}`} onChange={event => setCell(row, 'amount', event.target.value)} />
                <span className="text-[10px] text-gray-600">{draft.currency === 'TRY' ? '₺' : draft.currency}</span>
              </div></td>
              <td className="px-2 py-1 text-center"><input type="checkbox" className="size-3.5 accent-brand" checked={insured} disabled={busy}
                aria-label={`${row.name} · SGK`} onChange={event => setCell(row, 'insured', String(event.target.checked))} /></td>
              <td className="px-2 py-1"><select className={`${cell} max-w-28`} value={draft.method} disabled={busy} aria-label={`${row.name} · ${tx('Ödeme şekli', 'Payment method')}`}
                onChange={event => setCell(row, 'method', event.target.value)}>
                <option value="">—</option><option value="transfer">{tx('Havale', 'Transfer')}</option>
                <option value="cash">{tx('Elden', 'Cash')}</option>{insured && <option value="mixed">{tx('Havale + Elden', 'Transfer + Cash')}</option>}
              </select></td>
              {([
                ['official', tx('Şirket Havale', 'Company transfer'), insured, draft.official],
                ['cash', tx('Elden', 'Cash'), insured && draft.method === 'mixed', draft.method === 'mixed' ? draft.cash : computed.valid ? num(computed.cash_amount) : ''],
                ['sgk', tx('SGK masrafı', 'Social security cost'), insured, draft.sgk],
              ] as const).map(([key, label, editable, value]) => <td key={key} className="px-2 py-1">
                <input className={`${cell} w-[4.5rem] text-right tabular disabled:opacity-50`} value={editable || key === 'cash' ? value : ''} inputMode="decimal"
                  disabled={busy || !editable} placeholder="—" aria-label={`${row.name} · ${label}`}
                  onChange={event => setCell(row, key, event.target.value)} />
              </td>)}
              <td className="min-w-48 px-2 py-1 text-xs">
                {current?.payment_method && <button type="button" disabled={busy || payments.length > 0}
                  className="float-right rounded p-1 text-muted hover:bg-red-50 hover:text-red-700 disabled:opacity-30"
                  title={payments.length ? tx('Önce ödemeleri geri alın', 'Reverse payments first') : tx('Planı sil', 'Delete plan')}
                  aria-label={`${row.name} · ${tx('Planı sil', 'Delete plan')}`}
                  onClick={() => setConfirm({ row: current })}><Trash2 size={13} /></button>}
                {drafts[row.key] || !current?.payment_method ? (computed.valid ? <p className="tabular text-gray-600">
                  {tx('Kalan havale', 'Remaining transfer')} · {money(computed.bank_amount - computed.official_amount, draft.currency)}
                </p> : <span className="text-muted">—</span>) : payrollComponents.map(([component, tr, en]) => {
                  if (payrollTarget(current, component) <= 0) return null
                  const remaining = payrollRemaining(current, component, payments)
                  const last = payments.find(item => item.component === component)
                  const prior = row.preference
                  const previousAccount = loaded?.payments.find(item => item.payroll_id === prior?.id && item.component === component)?.expense.account_id
                  return <div key={component} className="flex flex-wrap items-baseline gap-x-2 py-0.5">
                    <span>{tx(tr, en)}</span>
                    {remaining > 0 ? <button type="button" className="hover:opacity-75"
                      onClick={() => setPayment({ row: current, component, label: tx(tr, en), remaining, previousAccount })}>
                      <Badge tone="red">{last ? tx('Kalan', 'Due') : tx('Ödenmedi', 'Unpaid')} · {money(remaining, current.currency)}</Badge>
                    </button> : last && <button type="button" className="hover:opacity-75"
                      title={tx('Ödemeyi geri al', 'Reverse payment')}
                      onClick={() => setConfirm({ row: current, reverse: { component, latest: last.id } })}>
                      <Badge tone="green">{tx('Ödendi', 'Paid')}</Badge>
                    </button>}
                    {last && remaining > 0 && <button type="button" className="text-gray-600 hover:underline"
                      onClick={() => setConfirm({ row: current, reverse: { component, latest: last.id } })}>{tx('Geri al', 'Undo')}</button>}
                    {last?.expense.account?.name && <span className="text-gray-600 text-[10px]">{last.expense.account.name}</span>}
                  </div>
                })}
              </td>
            </tr>
          })}</tbody>
        </table>}
    </Card>
    {employee && <PayrollEmployeeCard name={employee.name} member={employee.member} onClose={() => setEmployee(null)} />}
    {payment && <PayrollPaymentDialog {...payment} canSeeCash={me?.role === 'admin'} onClose={() => setPayment(null)}
      onSaved={() => { setPayment(null); refresh(); setMessage(tx('Ödeme kaydedildi.', 'Payment recorded.')) }} />}
    {confirm && <Modal title={confirm.reverse ? tx('Ödemeyi geri al', 'Reverse payment') : tx('Maaş planını sil', 'Delete salary plan')}
      onClose={() => { if (!busy) setConfirm(null) }} footer={<>
        <Button variant="ghost" disabled={busy} onClick={() => setConfirm(null)}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button variant="danger" disabled={busy} onClick={async () => {
          if (busy) return
          setBusy(true); setError('')
          const result = confirm.reverse
            ? await supabase.rpc('reverse_payroll_component', { p_payroll: confirm.row.id, p_component: confirm.reverse.component, p_latest_payment: confirm.reverse.latest })
            : await supabase.rpc('remove_payroll_plan', { p_payroll: confirm.row.id })
          setBusy(false)
          if (result.error) { setError(result.error.message); return }
          setDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== 'record-' + confirm.row.id)))
          setConfirm(null); refresh()
        }}>{confirm.reverse ? tx('Geri al', 'Reverse') : tx('Planı sil', 'Delete plan')}</Button>
      </>}>
      <p className="text-sm">{confirm.reverse
        ? tx('Bu kalemdeki kayıtlar geri alınacak ve bağlı hesap hareketleri kaldırılacak.', 'Recorded payments for this item and their account movements will be reversed.')
        : tx(`${confirm.row.employee_name} için maaş planı silinsin mi?`, `Delete the salary plan for ${confirm.row.employee_name}?`)}</p>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>}
  </>
}
