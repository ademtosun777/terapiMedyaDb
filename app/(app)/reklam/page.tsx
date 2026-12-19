'use client'

import { PagedRows } from '@/components/Pager'
import { FilterSelect } from '@/components/FilterSelect'

import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { AssignedAdSpendForm } from '@/components/AssignedAdSpendForm'
import { AdSpecialistAssignments } from '@/components/AdSpecialistAssignments'
import { DeleteAdSpendButton } from '@/components/DeleteAdSpendButton'
import { AdPricingEditor } from '@/components/AdPricingEditor'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, Lock, Loader2, Pencil, Plus, RefreshCw, Search, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { useLang } from '@/lib/i18n'
import { TINT, money, monthLabel, num, parseAmount, shiftPeriod } from '@/lib/format'
import { Button, Card, Empty, Modal, Notice, PageHeader, PeriodPicker, field } from '@/components/ui'

const managerIconColors = [
  '#b65c32', '#426caa', '#7455a6', '#357a63', '#ae4b78', '#8c6b28',
  '#26788c', '#9b504c', '#5965a8', '#65803f', '#955786', '#536e71',
]

type Sub = {
  id: number
  company_id: number
  currency: string
  ads_pricing: 'commission' | 'fixed_fee' | null
  ratio: number | null
  min_fee: number | null
  unit_price: number | null
  start_date: string
  end_date: string | null
  status: 'active' | 'paused' | 'ended'
  responsible_id: number | null
  companies: { name: string }
  services: { name: string }
  team_members: { full_name: string } | null
}

type Spend = {
  id: number
  subscription_id: number
  spend: number
  spend_currency: string
  calculated_fee: number | null
  override_fee: number | null
  override_reason: string | null
  locked: boolean
  orders: { id: number }[]
}

type SaveState = 'saving' | 'saved' | { error: string }

const SPEND_FIELDS = 'id, subscription_id, spend, spend_currency, calculated_fee, override_fee, override_reason, locked, orders(id)'
const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP']
// Filter key for ad services with no one responsible.
const NONE = '__none__'

// Same rule as calc_ad_fee() in the database; the database value is the one that counts.
function feeOf(s: Sub, spend: number | null) {
  if (s.ads_pricing === 'fixed_fee') return Number(s.unit_price ?? 0)
  if (!spend || !s.ratio) return 0
  return Math.round(Math.max(spend * Number(s.ratio), Number(s.min_fee ?? 0)) * 100) / 100
}

function runsIn(s: Sub, period: string) {
  const next = shiftPeriod(period, 1)
  return s.start_date < next
    && (s.status === 'active' || (s.status === 'ended' && !!s.end_date && s.end_date >= period))
    && (!s.end_date || s.end_date >= period)
}

/** Ad subscriptions running in the month (only the reklamcı's own when teamMemberId is given) and their spends. */
async function fetchPanel(
  supabase: ReturnType<typeof createClient>, teamMemberId: number | null, period: string,
): Promise<{ subs: Sub[]; spends: Spend[] } | { error: string }> {
  let q = supabase
    .from('subscriptions')
    .select('id, company_id, currency, ads_pricing, ratio, min_fee, unit_price, start_date, end_date, status, responsible_id, companies(name), services!inner(name, kind), team_members(full_name)')
    .eq('services.kind', 'ads')
    .neq('status', 'paused')
  if (teamMemberId !== null) q = q.eq('responsible_id', teamMemberId)
  const { data: s, error: e1 } = await q
  if (e1) return { error: e1.message }
  const subs = (s as unknown as Sub[]).filter(x => runsIn(x, period))
    .sort((a, b) => a.companies.name.localeCompare(b.companies.name, 'tr') || a.services.name.localeCompare(b.services.name, 'tr'))

  const { data: sp, error: e2 } = await supabase
    .from('ad_spends')
    .select(SPEND_FIELDS)
    .eq('period', period)
    .in('subscription_id', subs.map(x => x.id))
  if (e2) return { error: e2.message }
  return { subs, spends: sp as Spend[] }
}

type Tx = (tr: string, en: string) => string

export default function AdSpendPanel() {
  const { me } = useMe()
  return me?.role === 'reklamci' ? <AssignedAdSpendForm /> : <StaffAdSpendPanel />
}

function StaffAdSpendPanel() {
  const { sort: adSort, toggle: adToggle } = useSort<'customer' | 'type' | 'person' | 'rate' | 'minFee' | 'spend' | 'currency' | 'fee'>({ key: 'customer', dir: 'asc' })
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const admin = me?.role === 'admin'
  const canEdit = finance
  const { lang, tx } = useLang()

  // Harcamalar ay bitince girilir: varsayılan dönem geçen ay.
  const [period, setPeriod] = useState(() => {
    const month = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 7)
    return shiftPeriod(`${month}-01`, -1)
  })
  const [subs, setSubs] = useState<Sub[]>([])
  const [spends, setSpends] = useState<Record<number, Spend>>({})
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [saving, setSaving] = useState<Record<number, SaveState>>({})
  const [who, setWho] = useState<string>('')
  const [search, setSearch] = useState('')
  const [adType, setAdType] = useState('')
  const [editingPrice, setEditingPrice] = useState<Sub | null>(null)
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [entry, setEntry] = useState<{ id: string; amount: string } | null>(null)
  const [assigning, setAssigning] = useState(false)
  const [assignmentMessage, setAssignmentMessage] = useState('')
  const [reload, setReload] = useState(0)

  const supabase = useMemo(() => createClient(), [])

  useEffect(() => {
    if (!me) return
    let live = true
    fetchPanel(supabase, me.role === 'reklamci' ? me.teamMemberId ?? -1 : null, period).then(r => {
      if (!live) return
      setLoading(false)
      if ('error' in r) { setError(r.error); return }
      setError('')
      setSubs(r.subs)
      setSpends(Object.fromEntries(r.spends.map(x => [x.subscription_id, x])))
      setDrafts({})
      setSaving({})
    })
    return () => { live = false }
  }, [me, period, supabase, reload])

  async function save(sub: Sub, patch: Partial<Pick<Spend, 'spend' | 'spend_currency' | 'override_fee' | 'override_reason'>>) {
    const current = spends[sub.id]
    setSaving(s => ({ ...s, [sub.id]: 'saving' }))
    const row = {
      subscription_id: sub.id,
      period,
      spend: current?.spend ?? 0,
      spend_currency: current?.spend_currency ?? sub.currency,
      ...patch,
    }
    const { data, error } = await supabase
      .from('ad_spends')
      .upsert(row, { onConflict: 'subscription_id,period' })
      .select(SPEND_FIELDS)
      .single()
    if (error) {
      setSaving(s => ({ ...s, [sub.id]: { error: error.message } }))
      return false
    }
    setSpends(s => ({ ...s, [sub.id]: data as Spend }))
    setDrafts(d => { const n = { ...d }; delete n[sub.id]; return n })
    setSaving(s => ({ ...s, [sub.id]: 'saved' }))
    return true
  }

  function commitSpend(sub: Sub) {
    const text = drafts[sub.id]
    if (text === undefined) return
    const value = parseAmount(text)
    if (value === null && !spends[sub.id]) { setDrafts(d => { const n = { ...d }; delete n[sub.id]; return n }); return }
    if (value === null || Number.isNaN(value) || value < 0) {
      setSaving(s => ({ ...s, [sub.id]: { error: tx('Geçerli bir tutar yazın', 'Enter a valid amount') } }))
      return
    }
    if (spends[sub.id] && Number(spends[sub.id].spend) === value) {
      setDrafts(d => { const n = { ...d }; delete n[sub.id]; return n })
      return
    }
    save(sub, { spend: value })
  }

  const people = useMemo(() => {
    const m = new Map<string, number>()
    subs.forEach(s => { const n = s.team_members?.full_name ?? NONE; m.set(n, (m.get(n) ?? 0) + 1) })
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'tr'))
  }, [subs])

  const adTypes = [...new Set(subs.map(s => s.services.name))].sort((a, b) => a.localeCompare(b, lang))
  const searchTerms = search.toLocaleLowerCase('tr').trim().split(/\s+/).filter(Boolean)
  const managerIds = [...new Set(subs.flatMap(sub => sub.team_members && sub.responsible_id != null ? [sub.responsible_id] : []))]
    .sort((a, b) => a - b)
  const managerColors = new Map(managerIds.map((id, index) => [id, managerIconColors[index % managerIconColors.length]]))
  const visible = subs.filter(s =>
    searchTerms.every(term => `${s.companies.name} ${s.services.name} ${s.team_members?.full_name ?? ''}`.toLocaleLowerCase('tr').includes(term)) &&
    (!adType || s.services.name === adType) &&
    (!who || (s.team_members?.full_name ?? NONE) === who) &&
    (!onlyMissing || !spends[s.id]))

  const entered = subs.filter(s => spends[s.id]).length
  const totals = {
    budget: new Map<string, number>(),
    commission: new Map<string, number>(),
  }
  for (const sub of visible) {
    const spend = spends[sub.id]
    if (!spend) continue
    totals.budget.set(spend.spend_currency, (totals.budget.get(spend.spend_currency) ?? 0) + Number(spend.spend))
    totals.commission.set(sub.currency, (totals.commission.get(sub.currency) ?? 0) + Number(spend.override_fee ?? spend.calculated_fee ?? 0))
  }

  function refreshTable() {
    setLoading(true)
    setReload(value => value + 1)
  }

  const noTeamMember = me?.role === 'reklamci' && !me.teamMemberId
  const editable = subs.filter(sub => !spends[sub.id]?.locked)
  const entrySub = editable.find(sub => String(sub.id) === entry?.id)
  const entryValue = entry ? parseAmount(entry.amount) : null
  const entryState = entrySub ? saving[entrySub.id] : undefined
  const entryBusy = entryState === 'saving'

  return (
    <>
      <PageHeader title={tx('Reklam Yönetim', 'Ad Management')} subtitle={tx('Her reklam hizmeti için seçili dönemde reklam bütçesini girin. Ücret otomatik hesaplanır.', 'Enter the ad budget for each service in the selected period. The fee is calculated automatically.')}>
        <PeriodPicker value={period} onChange={p => { setLoading(true); setPeriod(p) }} />
        {admin && <Button variant="ghost" onClick={() => { setAssignmentMessage(''); setAssigning(true) }}>
          {tx('Reklam Yöneticisi Ata', 'Assign Ad Manager')}
        </Button>}
        {canEdit && <Button type="button" className="!px-3 !py-1.5 !text-xs" disabled={loading || !!error} onClick={() => setEntry({ id: '', amount: '' })}>
          <span className="inline-flex items-center gap-1.5"><Plus size={14} />{tx('Bütçe Ekle', 'Add Budget')}</span>
        </Button>}
      </PageHeader>
      {assignmentMessage && <div className="mb-3"><Notice tone="green">{assignmentMessage}</Notice></div>}
      {finance && editingPrice && <AdPricingEditor subscription={editingPrice}
        onClose={() => setEditingPrice(null)} onSaved={() => {
          setEditingPrice(null)
          setAssignmentMessage(tx('Reklam fiyatlaması güncellendi.', 'Ad pricing updated.'))
          refreshTable()
        }} />}
      {admin && assigning && <AdSpecialistAssignments period={period} onClose={() => setAssigning(false)}
        onSaved={message => {
          setAssigning(false)
          setAssignmentMessage(message)
          setWho('')
          refreshTable()
        }} />}
      {entry && <Modal title={tx('Bütçe Ekle', 'Add Budget')} onClose={() => { if (!entryBusy) setEntry(null) }}>
        <form className="space-y-3" onSubmit={async event => {
          event.preventDefault()
          if (!entrySub || entryBusy || entryValue === null || !Number.isFinite(entryValue) || entryValue < 0) return
          if (await save(entrySub, { spend: entryValue })) setEntry(null)
        }}>
          <p className="text-xs text-muted">{monthLabel(period, lang)}</p>
          {editable.length ? <>
            <label className="grid gap-1 text-xs">{tx('Klinik ve hizmet', 'Clinic and service')}
              <select className={field} value={entry.id} disabled={entryBusy} onChange={event => {
                const id = event.target.value
                const spend = spends[Number(id)]
                setEntry({ id, amount: spend ? num(Number(spend.spend)) : '' })
              }} required>
                <option value="">{tx('Hizmet seçin', 'Choose a service')}</option>
                {editable.map(sub => <option key={sub.id} value={sub.id}>{sub.companies.name} · {sub.services.name} · #{sub.id}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs">{tx('Reklam bütçesi tutarı', 'Ad budget amount')}{entrySub && ` (${spends[entrySub.id]?.spend_currency ?? entrySub.currency})`}
              <input className={field} value={entry.amount} inputMode="decimal" disabled={!entrySub || entryBusy} onChange={event => setEntry({ ...entry, amount: event.target.value })} required />
            </label>
            {typeof entryState === 'object' && <Notice tone="red">{entryState.error}</Notice>}
          </> : <p className="text-sm">{tx('Bu dönemde düzenlenebilir reklam hizmeti yok.', 'There are no editable ad services for this period.')}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={entryBusy} onClick={() => setEntry(null)}>{tx('Vazgeç', 'Cancel')}</Button>
            {editable.length > 0 && <Button type="submit" disabled={!entrySub || entryValue === null || !Number.isFinite(entryValue) || entryValue < 0 || entryBusy}>{tx('Kaydet', 'Save')}</Button>}
          </div>
        </form>
      </Modal>}

      {noTeamMember && <div className="mb-4"><Notice tone="red">{tx('Hesabınız bir ekip üyesine bağlı değil. Admin Kullanıcılar ekranından bağlamalı.', 'Your account is not linked to a team member. An admin must link it on the Users screen.')}</Notice></div>}
      {error && <div className="mb-4"><Notice tone="red">{error}</Notice></div>}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className={`rounded-full px-2.5 py-1 text-xs tabular text-ink ${entered === subs.length && subs.length > 0 ? 'bg-green-100' : 'bg-amber-100'}`}>
          {entered} / {subs.length} {tx('girildi', 'entered')}
        </span>
        <div className="relative min-w-56">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" autoComplete="off" className={`${field} w-full pl-9`} value={search} onChange={event => setSearch(event.target.value)}
            aria-label={tx('Müşteri, hizmet veya reklam yöneticisi ara', 'Search customer, service or ad manager')}
            placeholder={tx('Müşteri, hizmet veya reklam yöneticisi ara', 'Search customer, service or ad manager')} />
        </div>
        {finance && people.length > 1 && (
          <FilterSelect value={who} onChange={value => setWho(value)} className={field} aria-label={tx('Reklam Yöneticisi', 'Ad manager')}>
            <option value="">{tx('Tüm reklam yöneticileri', 'All ad managers')}</option>
            {people.map(([n, c]) => <option key={n} value={n}>{n === NONE ? tx('Sorumlu yok', 'No one assigned') : n} ({c})</option>)}
          </FilterSelect>
        )}
        <FilterSelect value={adType} onChange={value => setAdType(value)} className={field} aria-label={tx('Reklam türü', 'Ad type')}>
          <option value="">{tx('Tüm reklam türleri', 'All ad types')}</option>
          {adTypes.map(name => <option key={name} value={name}>{name}</option>)}
        </FilterSelect>
        <label className="flex items-center gap-2 text-sm ml-1">
          <input type="checkbox" checked={onlyMissing} onChange={e => setOnlyMissing(e.target.checked)} />
          {tx('Sadece girilmemişler', 'Only missing')}
        </label>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-muted">
          {([
            [tx('Toplam Bütçe', 'Total Budget'), totals.budget],
            [tx('Toplam Komisyon', 'Total Commission'), totals.commission],
          ] as const).map(([label, amounts]) => (
            <span key={label}>{label}: <b className="text-ink tabular">
              {loading || amounts.size === 0 ? '—' : [...amounts].sort(([a], [b]) => a.localeCompare(b))
                .map(([currency, amount]) => money(amount, currency)).join(' · ')}
            </b></span>
          ))}
        </div>
        <Button variant="ghost" type="button" disabled={loading || Object.values(saving).includes('saving')} onClick={refreshTable}>
          <span className="inline-flex items-center gap-1.5"><RefreshCw size={14} />{tx('Tabloyu yenile', 'Refresh table')}</span>
        </Button>
      </div>

      <Card className="overflow-x-auto">
        {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : visible.length === 0 ? (
          <Empty>{subs.length === 0 ? tx(`${monthLabel(period, lang)} için reklam hizmeti yok.`, `No ad services for ${monthLabel(period, lang)}.`) : tx('Bu filtrede satır yok.', 'Nothing matches this filter.')}</Empty>
        ) : (
          <table className="w-full text-sm min-w-[1000px]">
            <thead className="text-left text-ink" style={{ background: TINT.ads }}>
              <tr>
                <SortTh k="customer" sort={adSort} onSort={adToggle} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
                <SortTh k="type" sort={adSort} onSort={adToggle} firstDir="asc">{tx('Reklam türü', 'Ad type')}</SortTh>
                {finance && <SortTh k="person" sort={adSort} onSort={adToggle} firstDir="asc">{tx('Reklam Yöneticisi', 'Ad manager')}</SortTh>}
                <SortTh k="rate" sort={adSort} onSort={adToggle}>{tx('Oran', 'Rate')}</SortTh>
                <SortTh k="minFee" sort={adSort} onSort={adToggle}>{tx('Min. / sabit ücret', 'Min. / fixed fee')}</SortTh>
                <SortTh k="spend" sort={adSort} onSort={adToggle}>{tx('Reklam bütçesi', 'Ad budget')}</SortTh>
                <SortTh k="currency" sort={adSort} onSort={adToggle} firstDir="asc">{tx('Para birimi', 'Currency')}</SortTh>
                <SortTh k="fee" sort={adSort} onSort={adToggle} align="right">{tx('Ücret', 'Fee')}</SortTh>
                <th className="px-3 py-2.5 w-10" />
              </tr>
            </thead>
            <PagedRows key={JSON.stringify([period, adType, who, onlyMissing, searchTerms, adSort])} columns={finance ? 9 : 8} rows={sortRows(visible, adSort, (s, key) => ({
                customer: s.companies.name,
                type: s.services.name,
                person: s.team_members?.full_name,
                rate: s.ads_pricing === 'commission' ? Number(s.ratio ?? 0) : null,
                minFee: s.ads_pricing === 'fixed_fee' ? s.unit_price : s.min_fee,
                spend: spends[s.id]?.spend ?? null,
                currency: spends[s.id]?.spend_currency ?? s.currency,
                fee: spends[s.id]?.override_fee ?? spends[s.id]?.calculated_fee ?? null,
              })[key])} render={s => {
                const sp = spends[s.id]
                const locked = !!sp?.locked
                const linkedOrder = sp?.orders.length === 1 ? sp.orders[0] : null
                const draft = drafts[s.id]
                const draftValue = draft !== undefined ? parseAmount(draft) : null
                const shownSpend = draft !== undefined ? draft : sp ? num(sp.spend) : ''
                const fee = draft !== undefined && draftValue !== null && !Number.isNaN(draftValue)
                  ? feeOf(s, draftValue)
                  : sp ? Number(sp.override_fee ?? sp.calculated_fee ?? 0) : null
                const state = saving[s.id]
                const missing = !sp && draft === undefined
                return (
                  <tr key={s.id} className={`border-t border-hairline ${locked ? 'bg-gray-50 text-muted' : missing ? 'bg-red-50/50' : ''}`}>
                    <td className="px-4 py-2">
                      <Link href={`/musteriler/${s.company_id}`} className="text-ink hover:text-brand hover:underline">{s.companies.name}</Link>
                    </td>
                    <td className="px-3 py-2">{s.services.name}</td>
                    {finance && <td className="px-3 py-2">
                      {s.team_members ? <span className="inline-flex items-center gap-1.5" style={{ color: managerColors.get(s.responsible_id ?? -1) }}>
                        <UserRound size={14} className="shrink-0" aria-hidden="true" />
                        {s.team_members.full_name}
                      </span> : '—'}
                    </td>}
                    <td className="px-3 py-2 whitespace-nowrap tabular">
                      {s.ads_pricing === 'commission' ? `%${num(Number(s.ratio ?? 0) * 100).replace(/,00$/, '')}` : '—'}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap tabular">
                      {s.ads_pricing === 'fixed_fee'
                        ? <>{money(s.unit_price, s.currency, false)} <span className="text-muted">{tx('Sabit', 'Fixed')}</span></>
                        : s.min_fee == null ? '—' : money(s.min_fee, s.currency, false)}
                    </td>
                    <td className="px-3 py-2">
                        <input
                          inputMode="decimal"
                          aria-label={`${s.companies.name} ${tx('reklam bütçesi', 'ad budget')}`}
                          disabled={!canEdit || locked}
                          value={shownSpend}
                          placeholder={missing ? tx('girilmedi', 'missing') : ''}
                          onChange={e => setDrafts(d => ({ ...d, [s.id]: e.target.value }))}
                          onBlur={() => commitSpend(s)}
                          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                          className={`w-32 px-2.5 py-1.5 rounded-lg border text-right tabular outline-none focus:border-brand disabled:bg-transparent disabled:border-transparent
                            ${missing ? 'border-red-200 placeholder:text-red-400' : 'border-line'}`}
                        />
                      {sp && sp.spend_currency !== s.currency && (
                        <p className="text-amber-700 mt-1">{tx(`Fatura ${s.currency}: muhasebe tutarı kontrol etmeli`, `Billed in ${s.currency}: accounting should check the amount`)}</p>
                      )}
                    </td>
                    <td className="px-3 py-2">
                        <select
                          aria-label={tx('Bütçe para birimi', 'Budget currency')}
                          disabled={!canEdit || locked || !sp}
                          value={sp?.spend_currency ?? s.currency}
                          onChange={e => save(s, { spend_currency: e.target.value })}
                          className="appearance-none px-1.5 py-1.5 rounded-lg border border-line bg-white disabled:bg-transparent disabled:border-transparent">
                          {[...new Set([s.currency, ...CURRENCIES])].map(c => <option key={c}>{c}</option>)}
                        </select>
                    </td>
                    <td className="px-3 py-2 text-right tabular">
                      {fee === null ? '—' : money(fee, s.currency)}
                      {sp?.override_fee != null && (
                        <p className="text-amber-700" title={sp.override_reason ?? ''}>
                          {tx('Hesaplanan', 'Calculated')} {money(sp.calculated_fee, s.currency)}
                        </p>
                      )}
                      {finance && sp && !locked && <OverrideEditor sub={s} spend={sp} tx={tx} onSave={async patch => {
                        if (await save(s, patch)) refreshTable()
                      }} />}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center justify-end gap-0.5 whitespace-nowrap">
                      {finance && !locked && <button type="button" onClick={() => { setAssignmentMessage(''); setEditingPrice(s) }}
                        title={tx('Fiyatlamayı düzenle', 'Edit pricing')} aria-label={tx(`${s.companies.name} fiyatlamasını düzenle`, `Edit pricing for ${s.companies.name}`)}
                        className="inline-flex rounded-lg p-2 text-muted hover:bg-bg hover:text-brand"><Pencil size={15} /></button>}
                      {finance && sp && !locked && state !== 'saving' && <DeleteAdSpendButton
                        subscriptionId={s.id} period={period} label={`${s.companies.name} · ${s.services.name}`}
                        onDeleted={() => {
                          setSpends(current => Object.fromEntries(Object.entries(current).filter(([id]) => Number(id) !== s.id)))
                          setDrafts(current => Object.fromEntries(Object.entries(current).filter(([id]) => Number(id) !== s.id)))
                          setSaving(current => Object.fromEntries(Object.entries(current).filter(([id]) => Number(id) !== s.id)))
                        }} />}
                      {locked ? finance && linkedOrder
                        ? <Link href={`/siparisler?duzenle=${linkedOrder.id}`}
                          title={tx('Borçlandırıldı · Siparişi aç', 'Billed · Open order')}
                          aria-label={tx(`Sipariş #${linkedOrder.id} düzenle`, `Edit order #${linkedOrder.id}`)}
                          className="inline-flex rounded-lg p-2 text-muted hover:bg-white hover:text-brand"><Lock size={15} /></Link>
                        : <span className="inline-flex p-2" title={tx('Borçlandırıldı', 'Billed')}><Lock size={15} /></span>
                        : state === 'saving' ? <Loader2 size={15} className="animate-spin text-muted" />
                        : state === 'saved' ? <Check size={15} className="text-emerald-600" />
                        : typeof state === 'object' ? <span className="text-red-600" title={state.error}>{tx('Hata', 'Error')}</span>
                        : null}
                      </div>
                    </td>
                  </tr>
                )
              }} />
          </table>
        )}
      </Card>
      {Object.values(saving).some(s => typeof s === 'object') && (
        <div className="mt-3"><Notice tone="red">
          {tx('Bazı satırlar kaydedilemedi', 'Some rows could not be saved')}: {Object.values(saving).filter((s): s is { error: string } => typeof s === 'object').map(s => s.error).join(' · ')}
        </Notice></div>
      )}
      <p className="text-xs text-muted mt-3">
        {tx('Borçlandırılmış tutarı değiştirmek için ilgili siparişi düzenleyin.', 'To change a billed amount, edit the linked order.')}
      </p>
    </>
  )
}

/** Muhasebe/admin: istisna tutar (ör. anlaşmalı indirim) ve gerekçesi. */
function OverrideEditor({ sub, spend, tx, onSave }: {
  sub: Sub
  spend: Spend
  tx: Tx
  onSave: (p: { override_fee: number | null; override_reason: string | null }) => void
}) {
  const [open, setOpen] = useState(false)
  const [fee, setFee] = useState(spend.override_fee != null ? num(spend.override_fee) : '')
  const [reason, setReason] = useState(spend.override_reason ?? '')
  if (!open) {
    return <div className="mt-1"><button type="button" className="text-brand hover:underline" onClick={() => {
      setFee(spend.override_fee != null ? num(spend.override_fee) : '')
      setReason(spend.override_reason ?? '')
      setOpen(true)
    }}>{tx('Düzenle', 'Edit')}</button></div>
  }
  return (
    <div className="mt-1 flex flex-col items-end gap-1">
      <input value={fee} onChange={e => setFee(e.target.value)} placeholder={`${tx('Tutar', 'Amount')} (${sub.currency})`} inputMode="decimal"
        className="w-32 px-2 py-1 rounded-lg border border-line text-right" />
      <input value={reason} onChange={e => setReason(e.target.value)} placeholder={tx('Gerekçe', 'Reason')}
        className="w-40 px-2 py-1 rounded-lg border border-line" />
      <div className="flex gap-2">
        <button className="text-muted" onClick={() => setOpen(false)}>{tx('Vazgeç', 'Cancel')}</button>
        {spend.override_fee != null && (
          <button className="text-red-600" onClick={() => { onSave({ override_fee: null, override_reason: null }); setOpen(false) }}>{tx('Kaldır', 'Remove')}</button>
        )}
        <button className="text-brand font-medium" onClick={() => {
          const v = parseAmount(fee)
          if (v === null || Number.isNaN(v) || v < 0 || !reason.trim()) return
          onSave({ override_fee: v, override_reason: reason.trim() })
          setOpen(false)
        }}>{tx('Kaydet', 'Save')}</button>
      </div>
    </div>
  )
}
