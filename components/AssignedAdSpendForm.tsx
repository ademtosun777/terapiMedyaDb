'use client'

import { useEffect, useMemo, useState } from 'react'
import { Button, Card, Notice, PageHeader, PeriodPicker, field } from '@/components/ui'
import { num, parseAmount, periodOf } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'

type Assignment = {
  subscription_id: number; company_id: number; company: string; service: string
  currency: string; spend: number | null; locked: boolean
}

export function AssignedAdSpendForm() {
  const supabase = useMemo(() => createClient(), [])
  const { tx } = useLang()
  const [period, setPeriod] = useState(() => periodOf(new Date(), -1))

  return <>
    <PageHeader title={tx('Reklamcı Paneli', 'Ad Spend Panel')}>
      <PeriodPicker value={period} onChange={setPeriod} />
    </PageHeader>
    <SpendEntry key={period} period={period} supabase={supabase} />
  </>
}

function SpendEntry({ period, supabase }: { period: string; supabase: ReturnType<typeof createClient> }) {
  const { tx } = useLang()
  const [assignments, setAssignments] = useState<Assignment[] | null>(null)
  const [company, setCompany] = useState('')
  const [service, setService] = useState('')
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    supabase.rpc('ad_entry_assignments', { p_period: period }).abortSignal(controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (result.error) setError(result.error.message)
      else setAssignments(result.data as Assignment[])
    })
    return () => controller.abort()
  }, [period, supabase])

  const companies = [...new Map(assignments?.map(row => [String(row.company_id), row.company]))]
  const companyId = company || (companies.length === 1 ? companies[0][0] : '')
  const services = assignments?.filter(row => String(row.company_id) === companyId) ?? []
  const assignment = services.find(row => String(row.subscription_id) === service)
    ?? (services.length === 1 ? services[0] : undefined)
  const amount = draft ?? (assignment?.spend != null ? num(Number(assignment.spend)) : '')
  const value = parseAmount(amount)
  const canSave = !!assignment && !assignment.locked && value !== null && Number.isFinite(value) && value >= 0

  return <Card className="max-w-2xl p-5">
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault()
      if (!assignment || value === null || !canSave || busy) return
      setBusy(true)
      setError('')
      setSaved(false)
      const result = await supabase.rpc('save_assigned_ad_spend', {
        p_subscription: assignment.subscription_id, p_period: period, p_spend: value,
      })
      setBusy(false)
      if (result.error) { setError(result.error.message); return }
      setAssignments(rows => rows?.map(row => row.subscription_id === assignment.subscription_id ? { ...row, spend: value } : row) ?? null)
      setDraft(null)
      setSaved(true)
    }}>
      {error && <Notice tone="red">{error}</Notice>}
      {saved && <Notice tone="green">{tx('Harcama kaydedildi.', 'Spend saved.')}</Notice>}
      {!assignments && !error && <p className="text-sm text-muted">{tx('Atamalar yükleniyor…', 'Loading assignments…')}</p>}
      {companies.length > 0 && <>
        <label className="grid gap-1 text-sm font-semibold">{tx('Klinik', 'Clinic')}
          <select className={field} disabled={busy} value={companyId} onChange={event => {
            setCompany(event.target.value)
            setService('')
            setDraft(null)
            setSaved(false)
            setError('')
          }}>
            <option value="">{tx('Klinik seçin', 'Choose a clinic')}</option>
            {companies.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {companyId && <label className="grid gap-1 text-sm font-semibold">{tx('Reklam hizmeti', 'Ad service')}
          <select className={field} disabled={busy} value={assignment?.subscription_id ?? ''} onChange={event => {
            setService(event.target.value)
            setDraft(null)
            setSaved(false)
            setError('')
          }}>
            <option value="">{tx('Hizmet seçin', 'Choose a service')}</option>
            {services.map(row => <option key={row.subscription_id} value={row.subscription_id}>
              {row.service}{services.some(other => other !== row && other.service === row.service) ? ` · ${row.currency} · #${row.subscription_id}` : ''}
            </option>)}
          </select>
        </label>}
        {assignment && <>
          <label className="grid gap-1 text-sm font-semibold">{tx('Reklam harcaması', 'Ad spend')} ({assignment.currency})
            <input className={field} inputMode="decimal" value={amount} disabled={busy || assignment.locked} onChange={event => {
              setDraft(event.target.value)
              setSaved(false)
            }} />
          </label>
          {assignment.locked
            ? <p className="text-sm text-muted">{tx('Bu dönemin harcaması kilitli.', 'Spend for this period is locked.')}</p>
            : <Button type="submit" disabled={busy || !canSave}>{tx('Harcamayı Kaydet', 'Save Spend')}</Button>}
        </>}
      </>}
      {assignments && <p className="text-sm text-muted">{tx('Kliniği listede göremiyorsanız yöneticinizden atama isteyin.', 'If a clinic is missing, ask your admin to assign it to you.')}</p>}
    </form>
  </Card>
}
