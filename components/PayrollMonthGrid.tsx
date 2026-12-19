'use client'

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { FilterSelect } from '@/components/FilterSelect'
import Link from 'next/link'
import { PayrollPaymentDialog } from '@/components/PayrollPaymentDialog'
import { DEFAULT_PAGE_SIZE, Pager } from '@/components/Pager'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { Button, Card, Empty, Modal, Notice, PeriodPicker, Stat, THead, field, th } from '@/components/ui'
import { CircleX, FileText, HandCoins, Info, Undo2 } from 'lucide-react'
import { payrollMoney, monthLabel, num, parseAmount, shiftPeriod, TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { useMe } from '@/lib/me'
import { PAYROLL_PAYMENT_FIELDS, isArchivedPayrollPaid, payrollComponents, payrollPaymentColors, payrollRemaining, payrollTarget, roundMoney, type Component, type Payroll, type PayrollPayment } from '@/lib/payroll'
import { createClient } from '@/lib/supabase/client'

type Member = { id: number; full_name: string; payroll_name: string | null; active: boolean; start_date: string | null; end_date: string | null; department: { name: string } | null }
type Payment = PayrollPayment & { payroll_id: number }
type Row = { key: string; name: string; member: number | null; current: Payroll | null; history: Payroll[]; preference?: Payroll; outsourceAmount?: number; active: boolean; department: string }
type Draft = { amount: string; currency: string; insured: string; method: string; official: string; cash: string; sgk: string }
type SharedAmounts = { official_amount: number; sgk_cost: number }
type PayrollDefaults = SharedAmounts & { apply?: Partial<Record<keyof SharedAmounts, boolean>> }
type PaymentRequest = { row: Payroll; component: Component; label: string; remaining: number; previousAccount?: number; advance?: boolean }
const amountText = (value: number | null | undefined) => value == null ? '' : num(Number(value))
const cell = 'h-7 rounded-md border border-line bg-white px-1.5 text-xs focus:border-brand focus:outline-none'
const employeeComponents = payrollComponents.filter(([component]) => component !== 'sgk')

function PaymentDot({ paid, reserved = false }: { paid: boolean; reserved?: boolean }) {
  return <span aria-hidden="true" className={`inline-block size-1.5 shrink-0 rounded-full ${reserved ? 'bg-amber-400' : paid ? 'bg-emerald-500' : 'bg-red-500'}`} />
}
function initial(row: Row, previousMonth: string, defaults: PayrollDefaults): Draft {
  const record = row.current ?? row.history.find(item => item.period === previousMonth)
  const savedPlan = row.current?.payment_method ? row.current : null
  const plan = savedPlan ?? row.preference
  const insured = row.current?.insured ?? plan?.insured ?? record?.insured
  const useDefault = row.active && (!row.current || row.current.currency === 'TRY')
  const suggested = (key: keyof SharedAmounts) => savedPlan?.[key]
    ?? (useDefault && defaults.apply?.[key] ? defaults[key] : undefined)
    ?? plan?.[key]
    ?? (useDefault && defaults[key] > 0 ? defaults[key] : null)
  return {
    currency: row.current?.currency ?? 'TRY',
    amount: !row.current && row.outsourceAmount != null ? amountText(row.outsourceAmount)
      : record?.currency === 'TRY' || row.current ? amountText(record?.amount) : '',
    insured: String(insured === true), method: plan?.payment_method === 'mixed' && !insured ? '' : plan?.payment_method ?? '',
    official: amountText(suggested('official_amount')),
    cash: amountText(plan?.cash_amount),
    sgk: amountText(suggested('sgk_cost')),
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
  return {
    valid, amount: total, official_amount: officialAmount, bank_amount: roundMoney(total - cash),
    cash_amount: cash, sgk_cost: roundMoney(Number(sgk))
  }
}

function matchingHistory(item: Payroll, record: Payroll) {
  return record.team_member_id !== null
    ? item.team_member_id === record.team_member_id
    : item.team_member_id === null && item.employee_name === record.employee_name
}

function payrollOrder(row: Row) {
  const name = row.name.toLocaleLowerCase('tr')
  if (name === 'adem tosun') return -2
  if (/^(?:r\.\s*)?tolga ince(?:koca)?$/.test(name)) return -1
  const department = row.department.toLocaleLowerCase('tr')
  if (/\bceo\b|\bfounder\b|\bkurucu\b/.test(department)) return 0
  if (/\bmanager\b|genel müdür|proje yöneticisi/.test(department)) return 1
  return department ? 2 : 3
}

function SalaryHistoryLine({ records, currency, period }: { records: Payroll[]; currency: string; period: string }) {
  const { lang, tx } = useLang()
  const history = new Map<string, number>()
  for (const record of records) {
    if (record.currency === currency) {
      history.set(record.period, (history.get(record.period) ?? 0) + Number(record.amount))
    }
  }
  const points = Array.from({ length: 12 }, (_, index) => {
    const month = shiftPeriod(period, index - 11)
    return { month, index, amount: history.get(month) }
  }).filter((point): point is { month: string; index: number; amount: number } => point.amount !== undefined)
  if (!points.length) return null
  const amounts = points.map(point => point.amount)
  const low = Math.min(...amounts)
  const high = Math.max(...amounts)
  const plot = points.map(({ amount, index }) => ({
    x: 2 + index * 46 / 11,
    y: high === low ? 9 : 15 - (amount - low) * 12 / (high - low),
  }))
  const last = plot[plot.length - 1]
  const title = points.map(({ month, amount }) => `${monthLabel(month, lang)}: ${payrollMoney(amount, currency)}`).join(' · ')
  return <svg className="h-4 w-12 shrink-0 text-[#547c68]" viewBox="0 0 50 18" role="img"
    aria-label={`${tx('Son 1 yıl maaş geçmişi', 'Salary history for the last year')} · ${title}`}>
    <title>{title}</title>
    <polyline points={plot.map(point => `${point.x},${point.y}`).join(' ')}
      fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
    <circle cx={last.x} cy={last.y} r="1.75" fill="currentColor" />
  </svg>
}

const noopSubscribe = () => () => {}

export function PayrollMonthGrid({ initialPeriod, initialRecord, outsourceRevision, toolbar = true }: {
  initialPeriod: string; initialRecord: number | null; outsourceRevision: number; toolbar?: boolean
}) {
  const toolbarSlot = useSyncExternalStore(noopSubscribe, () => document.getElementById('payroll-toolbar'), () => null)
  const [department, setDepartment] = useState('')
  const { tx, lang, tn } = useLang()
  const { me } = useMe()
  const supabase = useMemo(() => createClient(), [])
  const [period, setPeriod] = useState(initialPeriod)
  const [focusedRecord, setFocusedRecord] = useState(initialRecord)
  const [loaded, setLoaded] = useState<{ period: string; rows: Row[]; payments: Payment[] } | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const { sort, toggle } = useSort<'roster' | 'member' | 'method' | 'official' | 'sgk'>({ key: 'roster', dir: 'asc' })
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [payment, setPayment] = useState<PaymentRequest | null>(null)
  const [confirm, setConfirm] = useState<{ row: Payroll; reverse?: { component: Component; latest: number } } | null>(null)
  const [note, setNote] = useState<{ row: Payroll; text: string } | null>(null)
  const [defaults, setDefaults] = useState<SharedAmounts>({ official_amount: 0, sgk_cost: 0 })
  const [applied, setApplied] = useState<Partial<Record<keyof SharedAmounts, boolean>>>({})
  const suggestions: PayrollDefaults = { ...defaults, apply: applied }
  const [officialInput, setOfficialInput] = useState('')
  const [sgkInput, setSgkInput] = useState('')
  const months = Array.from({ length: 3 }, (_, index) => shiftPeriod(period, index - 3))
  const previousMonth = months[2]
  const rows = loaded?.period === period ? loaded.rows : null
  const changed = (rows ?? []).filter(row => drafts[row.key])
  const visible = (rows ?? []).filter(row => (!focusedRecord || row.current?.id === focusedRecord)
    && (!department || row.department === department)
    && row.name.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr').trim()))
  const departments = [...new Set((rows ?? []).map(row => row.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'))
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / DEFAULT_PAGE_SIZE) - 1))
  const paymentMethods = {
    transfer: tx('Hesaba Havale', 'Bank transfer'),
    cash: tx('Nakit Ödeme', 'Cash payment'),
    mixed: tx('Havale + Nakit', 'Transfer + Cash'),
  }
  const ordered = sort.key === 'roster' ? visible : sortRows(visible, sort, (row, key) => {
    if (key === 'member') return row.member
    const draft = drafts[row.key] ?? initial(row, previousMonth, suggestions)
    if (key === 'method') return paymentMethods[draft.method as keyof typeof paymentMethods]
    if (key === 'roster' || draft.insured !== 'true') return null
    const amount = parseAmount(draft[key])
    return amount !== null && Number.isFinite(amount) ? amount : null
  })
  const tableRows = ordered.slice(currentPage * DEFAULT_PAGE_SIZE, (currentPage + 1) * DEFAULT_PAGE_SIZE)
  const totals = new Map<string, { salary: number; sgk: number }>()
  const personnel = new Set<number | string>()
  for (const row of rows ?? []) {
    const draft = drafts[row.key]
    const computed = draft && calculate(draft)
    const salary = computed?.valid ? computed.amount : Number(row.current?.amount ?? 0)
    const sgk = computed?.valid ? computed.sgk_cost : Number(row.current?.sgk_cost ?? 0)
    if (salary > 0) personnel.add(row.member ?? row.name)
    if (salary || sgk) {
      const currency = computed?.valid ? draft.currency : row.current?.currency ?? 'TRY'
      const line = totals.get(currency) ?? { salary: 0, sgk: 0 }
      totals.set(currency, { salary: line.salary + salary, sgk: line.sgk + sgk })
    }
  }

  const distribution = new Map<string, { due: number; paid: number; parts: Record<string, number>; paidParts: Record<string, number> }>()
  const paidByCurrency = new Map<string, number>()
  const sgk = new Map<string, { due: number; paid: number }>()
  for (const row of rows ?? []) {
    const record = row.current
    if (!record?.payment_method || isArchivedPayrollPaid(record)) continue
    const line = distribution.get(record.currency) ?? { due: 0, paid: 0, parts: {}, paidParts: {} }
    for (const [component] of employeeComponents) {
      const value = payrollTarget(record, component)
      line.due += value
      line.parts[component] = (line.parts[component] ?? 0) + value
    }
    const sgkLine = sgk.get(record.currency) ?? { due: 0, paid: 0 }
    sgkLine.due += Number(record.sgk_cost ?? 0)
    sgk.set(record.currency, sgkLine)
    for (const item of loaded?.payments ?? []) {
      if (item.payroll_id === record.id && item.component === 'sgk') sgkLine.paid += Number(item.credited) + Number(item.settlement_delta ?? 0)
      if (item.payroll_id !== record.id || item.component === 'sgk') continue
      line.paid += Number(item.credited) + Number(item.settlement_delta ?? 0)
      line.paidParts[item.component] = (line.paidParts[item.component] ?? 0) + Number(item.credited) + Number(item.settlement_delta ?? 0)
      paidByCurrency.set(item.expense.currency, (paidByCurrency.get(item.expense.currency) ?? 0) + Number(item.expense.amount))
    }
    distribution.set(record.currency, line)
  }
  const distributionAmount = (pick: (line: { due: number; paid: number; parts: Record<string, number>; paidParts: Record<string, number> }) => number) => {
    if (!rows) return '—'
    const values = [...distribution].filter(([, line]) => Math.abs(pick(line)) > 0.005)
    if (!values.length) return payrollMoney(0, 'TRY')
    return values.map(([currency, line]) => <span key={currency} className="block">{payrollMoney(roundMoney(Math.max(0, pick(line))), currency)}</span>)
  }

  const channelLines = (pick: (line: { parts: Record<string, number>; paidParts: Record<string, number> }, component: string) => number) =>
    [...distribution].map(([currency, line]) => <span key={currency} className="mt-1 block space-y-0.5 text-[11px] font-normal">
      {employeeComponents.map(([component, tr, en]) => [component, tr, en, roundMoney(pick(line, component))] as const).filter(([, , , value]) => value > 0.005).map(([component, tr, en, value]) =>
        <span key={component} className="flex items-center justify-between gap-2">
          <span className={`rounded-md px-1.5 py-0.5 ${payrollPaymentColors[component].badge}`}>{tx(tr, en)}</span>
          <span className="tabular">{payrollMoney(value, currency)}</span>
        </span>)}
    </span>)

  const [sgkPay, setSgkPay] = useState<{ accounts: { id: number; name: string }[]; account: string; date: string } | null>(null)
  const sgkOpen = [...sgk].reduce((sum, [, line]) => sum + Math.max(0, line.due - line.paid), 0)
  const sgkDeadline = shiftPeriod(period, 1).slice(0, 8) + '26'
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })
  async function openSgkPay() {
    setError('')
    const result = await supabase.from('accounts').select('id,name,kind,entities!inner(name)').eq('active', true).eq('kind', 'bank').eq('entities.name', 'Terapi Medya').order('name')
    if (result.error) { setError(result.error.message); return }
    const accounts = (result.data ?? []).map(item => ({ id: Number(item.id), name: String(item.name) }))
    setSgkPay({ accounts, account: String(accounts[0]?.id ?? ''), date: today })
  }
  const sgkPaid = [...sgk].some(([, line]) => line.paid > 0.005)
  async function reverseSgk() {
    if (busy || !window.confirm(tx(`${monthLabel(period, lang)} SGK ödemeleri geri alınsın mı? Gider kayıtları silinir, tutar hesaba geri döner.`, `Reverse social security payments for ${monthLabel(period, lang)}? Expenses are deleted and the amount returns to the account.`))) return
    setBusy(true); setError(''); setMessage('')
    const result = await supabase.rpc('reverse_payroll_sgk_month', { p_period: period })
    setBusy(false)
    if (result.error) { setError(result.error.message); return }
    refresh()
    setMessage(tx('SGK ödemesi geri alındı.', 'Social security payment reversed.'))
  }
  async function paySgk() {
    if (!sgkPay || busy) return
    setBusy(true); setError('')
    const result = await supabase.rpc('pay_payroll_sgk_month', { p_period: period, p_account: Number(sgkPay.account), p_date: sgkPay.date })
    setBusy(false)
    if (result.error) { setError(result.error.message); return }
    setSgkPay(null); refresh()
    setMessage(tx(`SGK ödemesi kaydedildi: ${payrollMoney(Number(result.data), 'TRY')}`, `Social security payment recorded: ${payrollMoney(Number(result.data), 'TRY')}`))
  }

  async function setDelivered(record: Payroll, delivered: boolean) {
    if (busy) return
    setBusy(true); setError(''); setMessage('')
    const result = await supabase.rpc('set_payroll_cash_delivered', { p_payroll: record.id, p_delivered: delivered })
    setBusy(false)
    if (result.error) { setError(result.error.message); return }
    refresh()
    setMessage(delivered ? tx(`${record.employee_name}: elden maaş teslim edildi.`, `${record.employee_name}: cash salary handed over.`)
      : tx(`${record.employee_name}: teslim geri alındı, para ayrılmış durumda.`, `${record.employee_name}: handover undone, cash stays reserved.`))
  }

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const [team, records, settings, preferences, outsource] = await Promise.all([
        supabase.from('team_members').select('id,full_name,payroll_name,active,start_date,end_date,department:lookups(name)')
          .eq('payroll_enabled', true).is('payroll_alias_of', null).abortSignal(controller.signal),
        supabase.rpc('payroll_recent_history', { p_period: period }).order('period', { ascending: false })
          .order('id', { ascending: false }).range(0, 499).abortSignal(controller.signal),
        supabase.from('payroll_settings').select('official_amount,sgk_cost').eq('id', 1).abortSignal(controller.signal).single(),
        supabase.rpc('payroll_previous_preferences', { p_period: period }).abortSignal(controller.signal),
        supabase.rpc('outsource_payroll_suggestions', { p_period: period }).abortSignal(controller.signal),
      ])
      if (controller.signal.aborted) return
      const failure = team.error ?? records.error ?? settings.error ?? preferences.error ?? outsource.error
      if (failure) { setError(failure.message); return }
      const entries = records.data as Payroll[]
      const batchSize = 500
      for (let offset = batchSize; entries.length === offset; offset += batchSize) {
        const more = await supabase.rpc('payroll_recent_history', { p_period: period })
          .order('period', { ascending: false }).order('id', { ascending: false })
          .range(offset, offset + batchSize - 1).abortSignal(controller.signal)
        if (controller.signal.aborted) return
        if (more.error) { setError(more.error.message); return }
        entries.push(...more.data as Payroll[])
      }
      const current = entries.filter(record => record.period === period)
      const former = entries.filter(record => record.period < period)
      const linked = new Set(current.map(record => record.team_member_id))
      const nextPeriod = shiftPeriod(period, 1)
      const members = team.data as unknown as Member[]
      const teamById = new Map(members.map(member => [member.id, member]))
      const previousPlans = new Map((preferences.data as Payroll[]).map(record => [record.team_member_id, record]))
      const outsourceAmounts = new Map((outsource.data as { team_member_id: number; amount: number }[])
        .map(item => [item.team_member_id, Number(item.amount)]))
      const next: Row[] = current.map(record => {
        const member = teamById.get(record.team_member_id ?? 0)
        return {
          key: 'record-' + record.id, name: member?.payroll_name ?? member?.full_name ?? record.employee_name, member: record.team_member_id,
          current: record, history: former.filter(item => matchingHistory(item, record)), active: !!member?.active,
          preference: previousPlans.get(record.team_member_id), outsourceAmount: outsourceAmounts.get(record.team_member_id ?? 0),
          department: member?.department?.name ?? record.position ?? '',
        }
      })
      for (const member of members) {
        if (linked.has(member.id) || (!member.active && !member.end_date) ||
          (member.start_date && member.start_date >= nextPeriod) || (member.end_date && member.end_date < period)) continue
        const history = former.filter(item => item.team_member_id === member.id)
        next.push({
          key: 'team-' + member.id, name: member.payroll_name ?? member.full_name, member: member.id, current: null,
          history, active: member.active, preference: previousPlans.get(member.id), outsourceAmount: outsourceAmounts.get(member.id),
          department: member.department?.name ?? history.find(item => item.position)?.position ?? ''
        })
      }
      const ids = [...new Set([...entries.filter(item => item.payment_method && item.period >= shiftPeriod(period, -3)),
      ...previousPlans.values()].map(item => item.id))]
      const payments = ids.length ? await supabase.from('payroll_payments').select('payroll_id,' + PAYROLL_PAYMENT_FIELDS)
        .in('payroll_id', ids).order('id', { ascending: false }).abortSignal(controller.signal) : { data: [], error: null }
      if (controller.signal.aborted) return
      if (payments.error) { setError(payments.error.message); return }
      next.sort((a, b) => {
        const order = payrollOrder(a)
        return order - payrollOrder(b)
          || (order > 0 ? a.department.localeCompare(b.department, 'tr') : 0)
          || a.name.localeCompare(b.name, 'tr')
      })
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
  }, [outsourceRevision, period, reload, supabase])

  function setCell(row: Row, key: keyof Draft, value: string) {
    setMessage('')
    setDrafts(current => {
      const next = { ...(current[row.key] ?? initial(row, previousMonth, suggestions)), [key]: value }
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
    setApplied(current => ({ ...current, [key]: true }))
    setDrafts(current => {
      const next = { ...current }
      for (const row of rows ?? []) {
        const draft = current[row.key] ?? initial(row, previousMonth, suggestions)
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
      return {
        valid, name: row.name, payload: {
          ...plan, id: row.current?.id ?? null, team_member_id: row.member, currency: draft.currency,
          bonus_amount: row.current?.bonus_amount ?? null,
          insured: draft.insured === 'true', payment_method: draft.method, original: row.current,
        }
      }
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

  async function saveNote() {
    if (!note || busy) return
    setBusy(true); setError('')
    const update = supabase.from('payroll_records').update({ notes: note.text.trim() || null }).eq('id', note.row.id)
    if (note.row.notes === null) update.is('notes', null)
    else update.eq('notes', note.row.notes)
    const { data, error } = await update.select('id').maybeSingle()
    setBusy(false)
    if (error || !data) {
      setError(error?.message ?? tx('Not başka bir oturumda değişti. Listeyi yenileyip yeniden deneyin.', 'The note changed in another session. Refresh the list and try again.'))
      return
    }
    setNote(null)
    refresh()
    setMessage(tx('Not kaydedildi.', 'Note saved.'))
  }

  const proposals = visible.filter(row => !row.current && !drafts[row.key] && calculate(initial(row, previousMonth, suggestions)).valid)
  const sortColumn: typeof toggle = (key, direction) => { toggle(key, direction); setPage(0) }
  const summaryAmount = (key: 'salary' | 'sgk' | 'combined') => {
    if (!rows) return '—'
    if (!totals.size) return payrollMoney(0, 'TRY')
    return [...totals].map(([currency, value]) => <span key={currency} className="block">
      {payrollMoney(key === 'combined' ? value.salary + value.sgk : value[key], currency)}
    </span>)
  }

  const toolbarContent = <>
    <div className="flex flex-wrap items-center gap-2">
      <fieldset disabled={busy || changed.length > 0} className="disabled:opacity-50">
        <PeriodPicker value={period} firstYear={2022} onChange={value => { setPeriod(value); setPage(0); setFocusedRecord(null); setDrafts({}); setApplied({}); setError(''); setMessage('') }} />
      </fieldset>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="flex items-baseline gap-2 rounded-lg border border-line bg-white px-3 py-1.5"><span className="font-semibold text-muted">{tx('Toplam Maliyet', 'Total cost')}</span><span className="font-bold tabular">{summaryAmount('combined')}</span></span>
        <span className="flex items-baseline gap-2 rounded-lg border border-line bg-white px-3 py-1.5"><span className="font-semibold text-muted">{tx('Personel', 'Employees')}</span><span className="font-bold tabular">{rows ? personnel.size : '—'}</span></span>
      </div>
    </div>
  </>

  return <>
    {toolbar && (toolbarSlot ? createPortal(toolbarContent, toolbarSlot) : <div className="mb-3">{toolbarContent}</div>)}
    <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
      <Stat label={tx('Toplam Maaş', 'Total salary')} value={<>{summaryAmount('salary')}{channelLines((line, c) => line.parts[c] ?? 0)}</>} />
      <Stat label={tx('Ödenen', 'Paid')} tint="color-mix(in srgb, #f4fbf6 var(--tm), transparent)" value={<>{distributionAmount(line => line.paid)}
        {paidByCurrency.size > 0 && <span className="mt-1 block space-y-0.5 text-[11px] font-normal text-gray-600">
          {[...paidByCurrency].sort(([x], [y]) => Number(y === 'TRY') - Number(x === 'TRY')).map(([currency, amount]) =>
            <span key={currency} className="flex justify-between gap-2"><span>{currency}</span><span className="tabular">{payrollMoney(roundMoney(amount), currency)}</span></span>)}
        </span>}</>} />
      <Stat label={tx('Kalan', 'Remaining')} tint="color-mix(in srgb, #fff8f0 var(--tm), transparent)" value={<>{distributionAmount(line => line.due - line.paid)}
        {channelLines((line, c) => Math.max(0, (line.parts[c] ?? 0) - (line.paidParts[c] ?? 0)))}</>} />
      <Stat label={tx('SGK Gideri', 'Social security cost')} tint={sgkOpen > 0.005 ? 'color-mix(in srgb, #fdeaea var(--tm), transparent)' : 'color-mix(in srgb, #f7f4fb var(--tm), transparent)'} textColor={sgkOpen > 0.005 ? 'color-mix(in srgb, #8f1d1d var(--im), #fff)' : undefined} value={<>{summaryAmount('sgk')}
        {[...sgk].filter(([, line]) => line.due > 0.005).map(([currency, line]) => <span key={currency} className="mt-1 block space-y-0.5 text-[11px] font-normal">
          <span className="flex justify-between gap-2"><span className="text-gray-600">{tx('Ödenen', 'Paid')}</span><span className="tabular text-green-700">{payrollMoney(roundMoney(line.paid), currency)}</span></span>
          <span className="flex justify-between gap-2"><span className="text-gray-600">{tx('Kalan', 'Remaining')}</span><span className={`tabular ${line.due - line.paid > 0.005 ? 'text-sm font-extrabold text-red-700' : 'text-gray-500'}`}>{payrollMoney(roundMoney(Math.max(0, line.due - line.paid)), currency)}</span></span>
        </span>)}
        {sgkOpen > 0.005 ? <span className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] font-normal">
          <span className={today > sgkDeadline ? 'font-bold text-red-700' : 'font-semibold text-red-700'}>{today > sgkDeadline ? tx('Gecikti! ', 'Overdue! ') : ''}{tx('Son gün', 'Due')} {sgkDeadline.split('-').reverse().join('.')}</span>
          <button type="button" disabled={busy} onClick={() => void openSgkPay()}
            className="rounded-lg bg-red-600 px-3 py-1 text-xs font-bold text-white shadow-sm hover:bg-red-700 disabled:opacity-50">{tx('SGK Öde', 'Pay')}</button>
        </span> : rows && sgk.size > 0 && <span className="mt-1.5 flex items-center gap-1.5 text-[11px] font-normal text-green-700"><PaymentDot paid />{tx('SGK ödendi', 'Paid')}</span>}
        {sgkPaid && <button type="button" disabled={busy} onClick={() => void reverseSgk()}
          className="mt-1 inline-flex items-center gap-1 text-[11px] font-normal text-gray-600 hover:text-red-700 hover:underline disabled:opacity-50">
          <Undo2 size={11} aria-hidden="true" />{tx('SGK ödemesini geri al', 'Reverse payment')}</button>}</>} />
      <Card className="grid min-w-0 content-center gap-2 px-4 py-2.5 !bg-[color-mix(in_srgb,#f5d5c0_var(--tm),transparent)]">
        {([
          ['official_amount', tx('Şirket Sabiti', 'Company fixed'), officialInput, setOfficialInput, 'text-[#6d3a06]'],
          ['sgk_cost', tx('SGK Primi', 'Social security'), sgkInput, setSgkInput, 'text-[#854823]'],
        ] as const).map(([key, label, value, setValue, tint]) => <div key={key} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-1.5">
          <label className="grid min-w-0 gap-0.5 text-xs font-medium">
            <span className="truncate" title={label}>{label}</span>
            <input className={`${cell} min-w-0 w-full text-left tabular !bg-[color-mix(in_srgb,#fbece2_var(--tm),transparent)] ${tint}`} inputMode="decimal" value={value}
              placeholder="0 ₺" disabled={busy || !rows} onChange={event => setValue(event.target.value)} />
          </label>
          <Button type="button" className="!rounded-md !bg-[color-mix(in_srgb,#fdefe5_var(--tm),transparent)] !px-2 !py-1 !text-xs !text-[color-mix(in_srgb,#87390b_var(--im),#fff)] hover:!bg-[color-mix(in_srgb,#ffe1cd_var(--tm),transparent)]"
            disabled={busy || !rows || !value.trim()} onClick={() => applyDefault(key)}>{tx('Uygula', 'Apply')}</Button>
        </div>)}
      </Card>
    </div>
    <div className="bg-white rounded-2xl border border-line p-3 mb-3 flex flex-wrap items-center gap-2">
      <input type="search" autoComplete="off" className={`${field} w-full sm:w-80`} value={query} onChange={event => { setQuery(event.target.value); setPage(0) }}
        aria-label={tx('Personel ara', 'Search employees')} placeholder={tx('Personel ara', 'Search employees')} />
      <FilterSelect className={`${field} w-56`} value={department} aria-label={tx('Departman', 'Department')}
        onChange={value => { setDepartment(value); setPage(0) }}>
        <option value="">{tx('Tüm departmanlar', 'All departments')}</option>
        {departments.map(name => <option key={name} value={name}>{tn(name)}</option>)}
      </FilterSelect>
      {focusedRecord && <Button variant="ghost" onClick={() => setFocusedRecord(null)}>{tx('Tüm personeli göster', 'Show all employees')}</Button>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {proposals.length > 0 && <Button variant="ghost" disabled={busy} onClick={() => setDrafts(current =>
          ({ ...current, ...Object.fromEntries(proposals.map(row => [row.key, initial(row, previousMonth, suggestions)])) }))}>
          {tx(`Görünen önerileri kullan (${proposals.length})`, `Use visible suggestions (${proposals.length})`)}
        </Button>}
        {changed.length > 0 && <Button variant="ghost" disabled={busy}
          onClick={() => { setDrafts({}); setError(''); refresh() }}>{tx('Vazgeç', 'Discard')}</Button>}
        <Button disabled={busy || changed.length === 0} onClick={save}>{busy ? tx('Kaydediliyor…', 'Saving…')
          : tx(`Planları Kaydet (${changed.length})`, `Save Plans (${changed.length})`)}</Button>
      </div>
    </div>
    {message && <div className="mb-2"><Notice tone="green">{message}</Notice></div>}
    {error && <div className="mb-2"><Notice tone="red">{error}</Notice></div>}
    <Card className="min-w-0">
      <div className="overflow-x-auto rounded-t-2xl">
        {!rows ? !error && <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : !visible.length
          ? <Empty>{tx('Personel bulunamadı.', 'No employees found.')}</Empty>
          : <table className="w-full min-w-[1030px] text-xs">
            <THead tint={TINT.team}>
              <SortTh k="member" sort={sort} onSort={sortColumn} firstDir="asc">{tx('Personel ID', 'Employee ID')}</SortTh>
              <th className={`${th} sticky left-0 z-10 bg-[#fdf1ec]`}>{tx('Personel', 'Employee')}</th>
              {months.map(month => <th key={month} className={`${th} whitespace-nowrap px-2`} title={monthLabel(month, lang)}>
                {new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { timeZone: 'UTC', month: 'short', year: '2-digit' }).format(new Date(month))}
              </th>)}
              <th scope="col" className="border-x border-[#efd4be] bg-[#f9dfcb] px-2 py-1.5 text-left text-[#73431f]">
                <span className="block text-[10px]">{tx('Seçili Ay', 'Selected Month')}</span>
                <span className="block whitespace-nowrap text-xs font-bold">{monthLabel(period, lang)}</span>
              </th>
              <th className="px-3 py-2.5 text-center text-xs">SGK</th>
              <SortTh k="method" sort={sort} onSort={sortColumn} firstDir="asc">{tx('Ödeme Tercihi', 'Payment preference')}</SortTh>
              <SortTh k="official" sort={sort} onSort={sortColumn}>{tx('Şirket Hesabından', 'From company account')}</SortTh>
              <th className={th}>{tx('Nakit Ödeme', 'Cash payment')}</th>
              <SortTh k="sgk" sort={sort} onSort={sortColumn}>{tx('SGK Masrafı', 'Social security cost')}</SortTh>
              <th className={th}>{tx('Ödeme Tercihi | Ödeme Yap', 'Payment Preference | Make Payment')}</th>
              <th scope="col" className="w-24 min-w-24 border-l border-hairline px-2 py-2 text-right">{tx('İşlemler', 'Actions')}</th>
            </THead>
            <tbody>{tableRows.map(row => {
              const draft = drafts[row.key] ?? initial(row, previousMonth, suggestions)
              const current = row.current
              const computed = calculate(draft)
              const insured = draft.insured === 'true'
              const payments = loaded?.payments.filter(item => item.payroll_id === current?.id) ?? []
              const fullyPaid = (record: Payroll, paymentRows: Payment[]) => !!record.payment_method
                && employeeComponents.every(([component]) => payrollRemaining(record, component, paymentRows) === 0)
              return <tr key={row.key} className={`border-t border-hairline ${drafts[row.key] ? 'bg-brand-soft/50' : ''}`}>
                <td className="whitespace-nowrap px-2 py-1.5 tabular text-gray-600">{row.member ?? '—'}</td>
                <td className={`sticky left-0 z-10 min-w-56 px-3 py-1.5 ${drafts[row.key] ? 'bg-brand-soft' : 'bg-white'}`}>
                  <Link href={`/rapor/maas/${row.member !== null ? 'ekip-' + row.member : 'arsiv-' + current?.id}`}
                    target="_blank" rel="noopener" className="flex w-full items-center justify-between gap-2 text-left hover:text-brand hover:underline">
                    <span title={tn(row.department) || undefined} className="whitespace-nowrap text-sm font-semibold">{row.name}</span>
                    <SalaryHistoryLine records={current ? [current, ...row.history] : row.history} currency={draft.currency} period={period} />
                  </Link>
                  {row.outsourceAmount != null && (!current || (current.currency === 'TRY' && Number(current.amount) !== row.outsourceAmount)) &&
                    <p className="text-[11px] text-[#23665d]">{tx('Dış kaynak önerisi', 'Outsource suggestion')} · {payrollMoney(row.outsourceAmount, 'TRY')}</p>}
                  {!current && draft.amount && row.outsourceAmount == null && <p className="text-[11px] text-gray-600">{tx('Geçen ayın önerisi', 'Prior month suggestion')}</p>}
                </td>
                {months.map(month => {
                  const records = row.history.filter(item => item.period === month)
                  return <td key={month} className="whitespace-nowrap px-2 py-2 text-xs tabular text-gray-600">
                    {records.length ? records.map(item => {
                      const archivedPaid = isArchivedPayrollPaid(item)
                      const paid = archivedPaid || fullyPaid(item, loaded?.payments.filter(payment => payment.payroll_id === item.id) ?? [])
                      const reserved = (loaded?.payments ?? []).some(payment => payment.payroll_id === item.id && payment.component === 'cash' && !payment.delivered_at)
                      const status = reserved ? tx('Ayrıldı, teslim edilmedi', 'Reserved, not handed over') : paid ? tx('Ödendi', 'Paid') : item.payment_method ? tx('Açık', 'Open') : tx('Ödeme durumu bilinmiyor', 'Payment status unknown')
                      return <Link key={item.id} href={`/maaslar?donem=${item.period}&kayit=${item.id}`}
                        title={status} className="flex items-center gap-1.5 hover:text-brand hover:underline">
                        {(archivedPaid || item.payment_method) && <PaymentDot paid={paid} reserved={reserved} />}
                        <span className="sr-only">{status}</span>{payrollMoney(item.amount, item.currency)}
                      </Link>
                    }) : '—'}
                  </td>
                })}
                <td className="border-x border-[#efd4be] bg-[#fff4e9] px-2 py-1"><div className="flex items-center gap-1">
                  {current?.payment_method && (() => {
                    const paid = isArchivedPayrollPaid(current) || fullyPaid(current, payments)
                    const reserved = payments.some(item => item.component === 'cash' && !item.delivered_at)
                    return <span title={reserved ? tx('Ayrıldı, teslim edilmedi', 'Reserved, not handed over') : paid ? tx('Ödendi', 'Paid') : tx('Açık', 'Open')}><PaymentDot paid={paid} reserved={reserved} /></span>
                  })()}
                  <input className={`${cell} w-[5.25rem] text-right tabular`} inputMode="decimal" value={draft.amount} disabled={busy}
                    aria-label={`${row.name} · ${tx('Maaş', 'Salary')}`} onChange={event => setCell(row, 'amount', event.target.value)} />
                  <span className="text-[10px] text-gray-600">{draft.currency === 'TRY' ? '₺' : draft.currency}</span>
                </div></td>
                <td className="px-2 py-1 text-center"><input type="checkbox" className="size-3.5 accent-brand" checked={insured} disabled={busy}
                  aria-label={`${row.name} · SGK`} onChange={event => setCell(row, 'insured', String(event.target.checked))} /></td>
                <td className="px-2 py-1"><select className={`${cell} w-28`} value={draft.method} disabled={busy} aria-label={`${row.name} · ${tx('Ödeme Tercihi', 'Payment preference')}`}
                  onChange={event => setCell(row, 'method', event.target.value)}>
                  <option value="">—</option><option value="transfer">{paymentMethods.transfer}</option>
                  <option value="cash">{paymentMethods.cash}</option>{insured && <option value="mixed">{paymentMethods.mixed}</option>}
                </select></td>
                {([
                  ['official', tx('Şirket Hesabından', 'From company account'), insured, draft.official],
                  ['cash', tx('Nakit Ödeme', 'Cash payment'), insured && draft.method === 'mixed', draft.method === 'mixed' ? draft.cash : computed.valid ? num(computed.cash_amount) : ''],
                  ['sgk', tx('SGK masrafı', 'Social security cost'), insured, draft.sgk],
                ] as const).map(([key, label, editable, value]) => <td key={key} className="px-2 py-1">
                  <input className={`${cell} w-[4.5rem] text-right tabular disabled:opacity-50`} value={editable || key === 'cash' ? value : ''} inputMode="decimal"
                    disabled={busy || !editable} placeholder="—" aria-label={`${row.name} · ${label}`}
                    onChange={event => setCell(row, key, event.target.value)} />
                </td>)}
                <td className="relative min-w-[22rem] py-1 pl-2 pr-7 text-xs">
                  {current?.payment_method && payments.length === 0 && <button type="button" disabled={busy}
                    className="absolute right-1 top-1 rounded p-1 text-muted hover:bg-red-50 hover:text-red-700 disabled:opacity-30"
                    title={tx('Planı sil', 'Delete plan')}
                    aria-label={`${row.name} · ${tx('Planı sil', 'Delete plan')}`}
                    onClick={() => setConfirm({ row: current })}><CircleX size={13} aria-hidden="true" /></button>}
                  {current && !drafts[row.key] && isArchivedPayrollPaid(current) ?
                    <span className="inline-flex rounded-md bg-[#c6efd6] px-1.5 py-0.5 text-[11px] font-semibold text-[#14633a]">{tx('Ödendi', 'Paid')}</span>
                    : drafts[row.key] || !current?.payment_method ? (computed.valid ? <div className="tabular text-gray-600">
                      {([
                        ['official', tx('Şirket Hesabından', 'From company account'), computed.official_amount],
                        ['transfer', tx('Hesaba Havale', 'Bank transfer'), computed.bank_amount - computed.official_amount],
                        ['cash', tx('Nakit Ödeme', 'Cash payment'), computed.cash_amount],
                      ] as const).filter(([, , amount]) => amount > 0.005).map(([key, label, amount]) => <div key={key} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-x-2 py-0.5">
                        <span className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-center text-[11px] ${payrollPaymentColors[key].badge}`}>{label}</span>
                        <span>{payrollMoney(amount, draft.currency)}</span>
                      </div>)}
                    </div> : <span className="text-muted">—</span>) : employeeComponents.map(([component, tr, en]) => {
                      if (payrollTarget(current, component) <= 0) return null
                      const remaining = payrollRemaining(current, component, payments)
                      const componentPayments = payments.filter(item => item.component === component)
                      const last = componentPayments[0]
                      const paymentTotals = new Map<number, { name: string | null; amounts: Map<string, number> }>()
                      for (const { expense } of componentPayments) {
                        const account = paymentTotals.get(expense.account_id) ?? { name: expense.account?.name ?? null, amounts: new Map() }
                        account.amounts.set(expense.currency, roundMoney((account.amounts.get(expense.currency) ?? 0) + Number(expense.amount)))
                        paymentTotals.set(expense.account_id, account)
                      }
                      const prior = row.preference
                      const previousAccount = loaded?.payments.find(item => item.payroll_id === prior?.id && item.component === component)?.expense.account_id
                      const accountNames = [...new Set([...paymentTotals.values()].flatMap(({ name }) => name ? [name] : []))]
                      const reserved = component === 'cash' && componentPayments.some(item => !item.delivered_at)
                      const advanceTotal = roundMoney(componentPayments.reduce((sum, item) => sum + (item.advance ? Number(item.credited) : 0), 0))
                      return <div key={component} className={`-mx-1 grid grid-cols-[8.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-0.5 rounded-md px-1 py-0.5`}>
                        <span className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-center text-[11px] ${payrollPaymentColors[component].badge}`}>{tx(tr, en)}</span>
                        <div className="space-y-0.5">
                          <div className="flex min-w-0 items-center gap-x-1.5">
                            {remaining > 0 ? <button type="button" disabled={busy}
                              className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold hover:opacity-80 disabled:opacity-50 bg-[#fbd5d5] text-[#8f1d1d]"
                              title={tx('Ödeme Yap', 'Make Payment')} aria-label={`${row.name} · ${tx(tr, en)} · ${tx('Ödeme Yap', 'Make Payment')}`}
                              onClick={() => setPayment({ row: current, component, label: tx(tr, en), remaining, previousAccount })}>
                              {last ? tx('Kalan', 'Due') : tx('Ödenmedi', 'Unpaid')} · {payrollMoney(remaining, current.currency)}
                            </button> : reserved ? <button type="button" disabled={busy}
                              className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold hover:opacity-80 disabled:opacity-50 bg-[#f7df7a] text-[#5a4300]"
                              title={tx('Para ayrıldı. Kişiye verince tıklayın; "Ödendi" olur.', 'Cash reserved. Click once handed over.')}
                              onClick={() => setDelivered(current, true)}>{tx('Ayrıldı', 'Reserved')}</button>
                            : last && (component === 'cash' && !componentPayments.every(item => item.advance)
                              ? <button type="button" disabled={busy} className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold hover:opacity-80 disabled:opacity-50 bg-[#c6efd6] text-[#14633a]"
                                title={tx('Teslim edildi. Geri almak için tıklayın.', 'Handed over. Click to undo.')}
                                onClick={() => { if (window.confirm(tx(`${current.employee_name}: teslim geri alınsın mı? Para "Ayrıldı" olarak kalır.`, `${current.employee_name}: undo handover? Cash stays reserved.`))) void setDelivered(current, false) }}>
                                {tx('Ödendi', 'Paid')}</button>
                              : <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold hover:opacity-80 disabled:opacity-50 bg-[#c6efd6] text-[#14633a]">{tx('Ödendi', 'Paid')}</span>)}
                            
{last && <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-gray-600">
                              {!!accountNames.length && <span className="truncate" title={accountNames.join(' · ')}>({accountNames.join(' · ')})</span>}
                              <button type="button" disabled={busy}
                                className="inline-grid size-4 shrink-0 place-items-center rounded-md text-[#b56a19] hover:text-[#8f5012] focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50"
                                title={tx('Ödemeyi geri al', 'Reverse payment')} aria-label={tx('Ödemeyi geri al', 'Reverse payment')}
                                onClick={() => setConfirm({ row: current, reverse: { component, latest: last.id } })}>
                                <Undo2 size={12} aria-hidden="true" />
                              </button>
                            </span>}
                          </div>
                          {advanceTotal > 0 && <div className="text-[11px] font-semibold tabular text-[#644982]">{tx('Avans', 'Advance')} · {payrollMoney(advanceTotal, current.currency)}</div>}
                          {[...paymentTotals].map(([id, { name, amounts }]) => {
                            const values = [...amounts].sort(([a], [b]) => Number(b === 'TRY') - Number(a === 'TRY'))
                              .map(([currency, amount]) => payrollMoney(amount, currency))
                            return <div key={id} className="text-[11px] tabular text-gray-600">
                              {paymentTotals.size > 1 && name && `${name} · `}
                              {values.join(' · ')}
                            </div>
                          })}
                        </div>
                      </div>
                    })}
                </td>
                <td className="w-24 min-w-24 border-l border-hairline px-2 py-1 text-right">
                  <div className="flex items-center justify-end gap-1">
                    {current?.payment_method && !isArchivedPayrollPaid(current) && (() => {
                      const component: Component | null = payrollRemaining(current, 'cash', payments) > 0 ? 'cash'
                        : payrollRemaining(current, 'transfer', payments) > 0 ? 'transfer' : null
                      if (!component) return null
                      return <button type="button" disabled={busy}
                        className="inline-flex rounded-md p-1.5 text-[#644982] hover:bg-[#f3eef9]"
                        title={tx('Avans ver (maaştan düşer)', 'Give advance (deducted from salary)')} aria-label={`${row.name} · ${tx('Avans ver', 'Give advance')}`}
                        onClick={() => setPayment({ row: current, component, label: tx('Maaş Avansı', 'Salary advance'), remaining: payrollRemaining(current, component, payments), advance: true })}>
                        <HandCoins size={15} />
                      </button>
                    })()}
                    {current && <button type="button" disabled={busy}
                      className={`inline-flex rounded-md p-1.5 hover:bg-[#fff3df] hover:text-[#b56a19] ${current.notes ? 'text-[#b56a19]' : 'text-muted'}`}
                      title={current.notes || tx('Not ekle', 'Add note')} aria-label={`${row.name} · ${current.notes ? tx('Notu düzenle', 'Edit note') : tx('Not ekle', 'Add note')}`}
                      onClick={() => { setError(''); setNote({ row: current, text: current.notes ?? '' }) }}>
                      <Info size={15} />
                    </button>}
                    <Link href={`/rapor/maas/${row.member !== null ? 'ekip-' + row.member : 'arsiv-' + current?.id}`}
                      target="_blank" rel="noopener" className="inline-flex rounded-md p-1.5 text-muted hover:bg-brand-soft hover:text-brand"
                      title={tx('Maaş bordrosunu aç', 'Open payroll statement')} aria-label={`${row.name} · ${tx('Maaş bordrosunu aç', 'Open payroll statement')}`}>
                      <FileText size={15} />
                    </Link>
                  </div>
                </td>
              </tr>
            })}</tbody>
          </table>}
      </div>
      <Pager page={currentPage} size={DEFAULT_PAGE_SIZE} total={visible.length} onPage={setPage} />
    </Card>
    {payment && <PayrollPaymentDialog {...payment} canSeeCash={me?.role === 'admin'} onClose={() => setPayment(null)}
      onSaved={() => { const wasAdvance = payment.advance; const wasCash = payment.component === 'cash'; setPayment(null); refresh()
        setMessage(wasAdvance ? tx('Avans kaydedildi ve maaştan düşüldü.', 'Advance recorded and deducted from salary.')
          : wasCash ? tx('Para kasadan ayrıldı. Teslim edince "Teslim et"e basın.', 'Cash reserved. Press "Hand over" once delivered.')
          : tx('Ödeme kaydedildi.', 'Payment recorded.')) }} />}
    {sgkPay && <Modal title={`${monthLabel(period, lang)} · ${tx('SGK Ödemesi', 'Social security payment')}`} onClose={() => { if (!busy) setSgkPay(null) }}>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); void paySgk() }}>
        <p className="text-sm">{tx('Ödenecek tutar', 'Amount')}: <b className="tabular">{payrollMoney(roundMoney(sgkOpen), 'TRY')}</b></p>
        <label className="grid gap-1 text-sm">{tx('Ödeme hesabı', 'Payment account')}
          <select className={field} value={sgkPay.account} disabled={busy} onChange={event => setSgkPay({ ...sgkPay, account: event.target.value })}>
            {sgkPay.accounts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
        <label className="grid gap-1 text-sm">{tx('Ödeme tarihi', 'Payment date')}
          <input type="date" className={field} value={sgkPay.date} max={today} disabled={busy} onChange={event => setSgkPay({ ...sgkPay, date: event.target.value })} /></label>
        {error && <Notice tone="red">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setSgkPay(null)}>{tx('Vazgeç', 'Cancel')}</Button>
          <Button type="submit" disabled={busy || !sgkPay.account || !sgkPay.date}>{tx('Ödemeyi Kaydet', 'Record payment')}</Button>
        </div>
      </form>
    </Modal>}
    {note && <Modal title={`${note.row.employee_name} · ${tx('Maaş Notu', 'Payroll note')}`}
      onClose={() => { if (!busy) { setNote(null); setError('') } }}>
      <form className="space-y-3" onSubmit={event => { event.preventDefault(); void saveNote() }}>
        <textarea className={`${field} w-full`} rows={8} value={note.text} disabled={busy}
          aria-label={tx('Maaş Notu', 'Payroll note')} onChange={event => setNote({ ...note, text: event.target.value })} />
        {error && <Notice tone="red">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => { setNote(null); setError('') }}>{tx('Vazgeç', 'Cancel')}</Button>
          <Button type="submit" disabled={busy}>{tx('Kaydet', 'Save')}</Button>
        </div>
      </form>
    </Modal>}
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
