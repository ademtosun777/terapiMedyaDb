'use client'

import { useEffect, useMemo, useState } from 'react'
import { FilterSelect } from '@/components/FilterSelect'
import Link from 'next/link'
import { Check, Lock, RefreshCw } from 'lucide-react'
import { DeleteAdSpendButton } from '@/components/DeleteAdSpendButton'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { Button, Card, Empty, Notice, PageHeader, PeriodPicker, THead, field } from '@/components/ui'
import { num, parseAmount, periodOf, TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'

type Assignment = {
  subscription_id: number; company: string; service: string
  currency: string; spend: number | null; locked: boolean
}

export function AssignedAdSpendForm() {
  const supabase = useMemo(() => createClient(), [])
  const { tx } = useLang()
  const [period, setPeriod] = useState(() => periodOf(new Date(), -1))

  return <>
    <PageHeader title={tx('Reklam Yönetim', 'Ad Management')}>
      <Link href="/reklam-gecmisi" className={field}>{tx('Bütçe Geçmişim', 'My Budget History')}</Link>
      <PeriodPicker value={period} onChange={setPeriod} />
    </PageHeader>
    <SpendTable key={period} period={period} supabase={supabase} />
  </>
}

function SpendTable({ period, supabase }: { period: string; supabase: ReturnType<typeof createClient> }) {
  const { tx } = useLang()
  const [rows, setRows] = useState<Assignment[] | null>(null)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [adType, setAdType] = useState('')
  const [search, setSearch] = useState('')
  const { sort, toggle } = useSort<'company' | 'service' | 'spend' | 'currency'>({ key: 'company', dir: 'asc' })
  const adTypes = [...new Set(rows?.map(row => row.service))].sort((a, b) => a.localeCompare(b))
  const searchTerms = search.toLocaleLowerCase('tr').trim().split(/\s+/).filter(Boolean)
  const visible = rows?.filter(row => (!adType || row.service === adType)
    && searchTerms.every(term => `${row.company} ${row.service}`.toLocaleLowerCase('tr').includes(term))) ?? []

  useEffect(() => {
    const controller = new AbortController()
    supabase.rpc('ad_entry_assignments', { p_period: period }).abortSignal(controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (result.error) setError(result.error.message)
      else { setError(''); setRows(result.data as Assignment[]) }
    })
    return () => controller.abort()
  }, [period, reload, supabase])

  function updateSpend(id: number, spend: number | null) {
    setRows(current => current?.map(row => row.subscription_id === id ? { ...row, spend } : row) ?? null)
  }

  return <>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted">{tx('Yeni klinik atandıysa listeyi yenile. Klinik hâlâ görünmüyorsa yöneticinden atama iste.', 'Refresh after a new clinic is assigned. If it is still missing, ask your admin to assign it.')}</p>
      <div className="flex flex-wrap gap-2">
      <input type="search" autoComplete="off" className={field} value={search} onChange={event => setSearch(event.target.value)}
        aria-label={tx('Klinik veya hizmet ara', 'Search clinic or service')} placeholder={tx('Klinik veya hizmet ara', 'Search clinic or service')} />
      <FilterSelect className={field} value={adType} onChange={value => setAdType(value)} aria-label={tx('Reklam türü', 'Ad type')}>
        <option value="">{tx('Tüm reklam türleri', 'All ad types')}</option>
        {adTypes.map(name => <option key={name} value={name}>{name}</option>)}
      </FilterSelect>
      <Button variant="ghost" type="button" onClick={() => { setAdType(''); setReload(value => value + 1) }}>
        <span className="inline-flex items-center gap-1.5"><RefreshCw size={14} />{tx('Atamaları yenile', 'Refresh assignments')}</span>
      </Button>
      </div>
    </div>
    {error && <Notice tone="red">{error}</Notice>}
    <Card className="overflow-x-auto">
      {!rows ? !error && <Empty>{tx('Atamalar yükleniyor…', 'Loading assignments…')}</Empty>
        : visible.length === 0 ? <Empty>{adType || searchTerms.length ? tx('Bu filtreye uygun satır yok.', 'No rows match these filters.') : tx('Bu dönem için atanmış reklam hizmetin yok.', 'You have no assigned ad services for this period.')}</Empty>
        : <table className="w-full min-w-[540px] text-sm">
          <THead tint={TINT.ads}>
            <SortTh k="company" sort={sort} onSort={toggle} firstDir="asc">{tx('Klinik', 'Clinic')}</SortTh>
            <SortTh k="service" sort={sort} onSort={toggle} firstDir="asc">{tx('Reklam hizmeti', 'Ad service')}</SortTh>
            <SortTh k="spend" sort={sort} onSort={toggle}>{tx('Reklam bütçesi', 'Ad budget')}</SortTh>
            <SortTh k="currency" sort={sort} onSort={toggle} firstDir="asc">{tx('Para birimi', 'Currency')}</SortTh>
          </THead>
          <tbody>{sortRows(visible, sort, (row, key) => row[key]).map(row => (
            <SpendRow key={row.subscription_id} row={row} period={period}
              onSaved={spend => updateSpend(row.subscription_id, spend)} supabase={supabase} />
          ))}</tbody>
        </table>}
    </Card>
  </>
}

function SpendRow({ row, period, onSaved, supabase }: {
  row: Assignment; period: string; onSaved: (spend: number | null) => void; supabase: ReturnType<typeof createClient>
}) {
  const { tx, tn } = useLang()
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const amount = draft ?? (row.spend == null ? '' : num(Number(row.spend)))
  const value = parseAmount(amount)
  const valid = value !== null && Number.isFinite(value) && value >= 0
  const label = `${row.company} · ${row.service}`

  return <tr className="border-t border-hairline">
    <td className="px-4 py-2 font-semibold">{row.company}</td>
    <td className="px-4 py-2">{tn(row.service)}</td>
    <td className="px-4 py-2">
      <div className="flex items-center gap-1">
      <form className="flex items-center gap-2" onSubmit={async event => {
        event.preventDefault()
        if (!valid || busy || row.locked || draft === null) return
        setBusy(true)
        setError('')
        const result = await supabase.rpc('save_assigned_ad_spend', {
          p_subscription: row.subscription_id, p_period: period, p_spend: value,
        })
        setBusy(false)
        if (result.error) { setError(result.error.message); return }
        onSaved(value)
        setDraft(null)
      }}>
        <input className={`${field} w-28 text-right`} inputMode="decimal" aria-label={`${label} · ${tx('Reklam bütçesi', 'Ad budget')}`}
          placeholder="—" value={amount} disabled={busy || row.locked} onChange={event => setDraft(event.target.value)} />
        {row.locked ? <span title={tx('Borçlandırıldı', 'Billed')}><Lock size={15} /></span> :
          <button type="submit" disabled={!valid || busy || draft === null} className="rounded-lg p-2 text-brand hover:bg-orange-50 disabled:opacity-25"
            title={tx('Bütçeyi kaydet', 'Save budget')} aria-label={`${label} · ${tx('Bütçeyi kaydet', 'Save budget')}`}><Check size={16} /></button>}
      </form>
      {row.spend != null && !row.locked && !busy && <DeleteAdSpendButton subscriptionId={row.subscription_id} period={period}
        label={label} onDeleted={() => { onSaved(null); setDraft(null); setError('') }} />}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
    </td>
    <td className="px-4 py-2 text-xs text-muted">{row.currency}</td>
  </tr>
}
