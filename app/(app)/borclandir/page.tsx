'use client'

import { PagedRows } from '@/components/Pager'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { TINT, invoiceLabel, money, monthLabel, num, parseAmount, periodOf } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { Badge, Button, Card, Empty, Notice, PageHeader, PeriodPicker } from '@/components/ui'

type Line = {
  subscription_id: number
  company: string
  service: string
  kind: 'fixed' | 'ads'
  currency: string
  invoice_type: string
  responsible: string | null
  spend: number | null
  spend_currency: string | null
  calculated: number | null
  amount: number | null
  status: 'ready' | 'missing_spend' | 'billed' | 'legacy_billed'
  note: string
  starts_this_month: boolean
}

type T = [string, string]
const GROUPS: { status: Line['status']; title: T; help: T; tone: 'green' | 'red' | 'amber' | 'gray' }[] = [
  { status: 'ready', tone: 'green',
    title: ['Borçlandırılacak', 'To be billed'],
    help: ['Tutarı 1’den az olanlar varsayılan olarak seçili değil.', 'Lines under 1 are not selected by default.'] },
  { status: 'missing_spend', tone: 'red',
    title: ['Harcaması girilmemiş reklam hizmetleri', 'Ad services without a spend'],
    help: ['Reklamcı harcamayı girince burada hazır olur. İsterseniz tutar yazıp şimdi borçlandırabilirsiniz.', 'They become ready once the ads specialist enters the spend. You can also type an amount and bill now.'] },
  { status: 'legacy_billed', tone: 'amber',
    title: ["Sheets'ten zaten borçlandırılmış", 'Already billed in Sheets'],
    help: ['Bu müşteri + hizmet + ay için eski sistemden gelen bir sipariş var. Tekrar borçlandırmak için seçin.', 'An order for this customer + service + month came from the old sheet. Select it to bill again.'] },
  { status: 'billed', tone: 'gray',
    title: ['Bu ay borçlandırılmış', 'Billed this month'],
    help: ['Aynı abonelik aynı ay için ikinci kez borçlandırılamaz.', 'A subscription cannot be billed twice for the same month.'] },
]

export default function BillingPage() {
  const { sort: billingSort, toggle: billingToggle } = useSort<'customer' | 'person' | 'invoice' | 'spend' | 'amount'>({ key: 'customer', dir: 'asc' })
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx } = useLang()
  const i = lang === 'en' ? 1 : 0
  // Ay bitip harcamalar girildikten sonra borçlandırılır: varsayılan geçen ay.
  const [period, setPeriod] = useState(periodOf(new Date(), -1))
  const [lines, setLines] = useState<Line[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [amounts, setAmounts] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [running, setRunning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)

  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    supabase.rpc('billing_preview', { p_period: period }).then(({ data, error }) => {
      if (!live) return
      setLoading(false)
      if (error) {
        setLoadError(error.message)
        setLines([])
        setSelected(new Set())
        setConfirming(false)
        return
      }
      setLoadError('')
      const rows = data as Line[]
      setLines(rows)
      setAmounts({})
      setSelected(new Set(rows.filter(l => l.status === 'ready' && Number(l.amount) >= 1).map(l => l.subscription_id)))
      setConfirming(false)
    })
    return () => { live = false }
  }, [period, reload, supabase])

  const amountOf = (l: Line) => {
    const t = amounts[l.subscription_id]
    if (t !== undefined) { const v = parseAmount(t); return v === null || Number.isNaN(v) ? null : v }
    return l.amount === null ? null : Number(l.amount)
  }

  const chosen = lines.filter(l => selected.has(l.subscription_id))
  const invalid = chosen.filter(l => { const a = amountOf(l); return a === null || a < 0 })
  const totals = chosen.reduce<Record<string, number>>((t, l) => {
    t[l.currency] = (t[l.currency] ?? 0) + (amountOf(l) ?? 0)
    return t
  }, {})
  const payload = chosen.map(l => ({ subscription_id: l.subscription_id, amount: amountOf(l) }))
  const canConfirm = confirming && chosen.length > 0 && invalid.length === 0

  function toggle(id: number, on: boolean) {
    setSelected(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
  }

  async function run() {
    if (running || !canConfirm || loading) return
    setRunning(true)
    setMessage(null)
    const { data, error } = await supabase.rpc('run_billing', { p_period: period, p_lines: payload })
    setRunning(false)
    setConfirming(false)
    if (error) { setMessage({ tone: 'red', text: error.message }); return }
    setLoading(true)
    setMessage({ tone: 'green', text: tx(`${data} sipariş oluşturuldu. Reklam harcamaları kilitlendi, müşteri avansları yeni siparişlere dağıtıldı.`, `${data} orders created. Ad spends are locked and customer advances were applied to the new orders.`) })
    setReload(r => r + 1)
  }

  return (
    <>
      <PageHeader title={tx('Aylık Borçlandır', 'Monthly Billing')} subtitle={tx('Dönemi seç, borçlandırılacak hizmetleri işaretle, ardından önizlemeyi kontrol edip onayla.', 'Choose the month, select services, then review and confirm the preview.')}>
        <PeriodPicker value={period} onChange={p => { setLoading(true); setMessage(null); setPeriod(p) }} />
      </PageHeader>

      {message && <div className="mb-4"><Notice tone={message.tone}>{message.text}</Notice></div>}

      {loading ? <Card><Empty>{tx('Yükleniyor…', 'Loading…')}</Empty></Card> : loadError ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-red-700">{tx('Abonelik listesi yüklenemedi.', 'Could not load subscriptions.')}
            <span className="block text-xs text-gray-600">{loadError}</span>
          </p>
          <Button variant="ghost" onClick={() => { setLoading(true); setReload(value => value + 1) }}>{tx('Tekrar dene', 'Retry')}</Button>
        </Card>
      ) : lines.length === 0 ? (
        <Card><Empty>{tx(`${monthLabel(period, lang)} için çalışan abonelik yok.`, `No running subscriptions in ${monthLabel(period, lang)}.`)}</Empty></Card>
      ) : (
        <div className="space-y-4">
          {GROUPS.map(g => {
            const rows = lines.filter(l => l.status === g.status)
            if (rows.length === 0) return null
            const selectable = g.status !== 'billed'
            const allOn = rows.every(r => selected.has(r.subscription_id))
            return (
              <Card key={g.status} className="overflow-x-auto">
                <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-line">
                  <h2 className="text-sm font-semibold">{g.title[i]}</h2>
                  <Badge tone={g.tone}>{rows.length}</Badge>
                  <p className="text-xs text-muted w-full sm:w-auto sm:ml-2">{g.help[i]}</p>
                </div>
                <table className="w-full text-sm min-w-[860px]">
                  <thead className="text-xs text-left text-ink" style={{ background: TINT.billing }}>
                    <tr>
                      <th className="pl-4 py-2 w-8">
                        {selectable && (
                          <input type="checkbox" aria-label={tx('Hepsini seç', 'Select all')} checked={allOn}
                            onChange={e => rows.forEach(r => toggle(r.subscription_id, e.target.checked))} />
                        )}
                      </th>
                      <SortTh k="customer" sort={billingSort} onSort={billingToggle} firstDir="asc">{tx('Müşteri / hizmet', 'Customer / service')}</SortTh>
                      <SortTh k="person" sort={billingSort} onSort={billingToggle} firstDir="asc">{tx('Sorumlu', 'Responsible')}</SortTh>
                      <SortTh k="invoice" sort={billingSort} onSort={billingToggle} firstDir="asc">{tx('Fatura', 'Invoice')}</SortTh>
                      <SortTh k="spend" sort={billingSort} onSort={billingToggle} align="right">{tx('Harcama', 'Spend')}</SortTh>
                      <SortTh k="amount" sort={billingSort} onSort={billingToggle} align="right" className="w-44">{tx('Tutar (KDV hariç)', 'Amount (excl. VAT)')}</SortTh>
                    </tr>
                  </thead>
                  <PagedRows columns={6} rows={sortRows(rows, billingSort, (l, key) => ({
                customer: l.company + " ? " + l.service,
                person: l.responsible,
                invoice: invoiceLabel(l.invoice_type, lang),
                spend: l.spend,
                amount: l.amount,
              })[key])} render={l => {
                      const on = selected.has(l.subscription_id)
                      const a = amountOf(l)
                      const changed = amounts[l.subscription_id] !== undefined
                      return (
                        <tr key={l.subscription_id} className={`border-t border-hairline ${!on && selectable ? 'text-muted' : ''}`}>
                          <td className="pl-4 py-2">
                            {selectable && (
                              <input type="checkbox" aria-label={`${l.company} ${tx('seç', 'select')}`} checked={on}
                                onChange={e => toggle(l.subscription_id, e.target.checked)} />
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <p className="font-medium text-ink">{l.company}</p>
                            <p className="text-xs text-muted">
                              {l.service}
                              {l.starts_this_month && <> · <span className="text-sky-700">{tx('bu ay başladı', 'started this month')}</span></>}
                              {l.note && <> · <span className="text-amber-700">{l.note}</span></>}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-xs">{l.responsible ?? '—'}</td>
                          <td className="px-3 py-2 text-xs whitespace-nowrap">{invoiceLabel(l.invoice_type, lang)}</td>
                          <td className="px-3 py-2 text-right tabular text-xs">
                            {l.kind === 'ads' ? (l.spend === null ? <span className="text-red-600">{tx('girilmedi', 'missing')}</span> : money(l.spend, l.spend_currency ?? l.currency)) : ''}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {g.status === 'billed' ? <span className="tabular">{money(l.amount, l.currency)}</span> : (
                              <div className="flex items-center justify-end gap-1.5">
                                <span className="text-xs text-muted">{l.currency}</span>
                                <input inputMode="decimal" aria-label={`${l.company} ${tx('tutar', 'amount')}`}
                                  value={amounts[l.subscription_id] ?? (l.amount === null ? '' : num(l.amount))}
                                  onChange={e => {
                                    setAmounts(m => ({ ...m, [l.subscription_id]: e.target.value }))
                                    toggle(l.subscription_id, true)
                                  }}
                                  className={`w-28 px-2 py-1 rounded-lg border text-right tabular outline-none focus:border-brand
                                    ${on && (a === null || a < 0) ? 'border-red-300' : changed ? 'border-amber-300 bg-amber-50' : 'border-line'}`} />
                              </div>
                            )}
                            {changed && l.calculated !== null && (
                              <p className="text-[11px] text-muted mt-0.5">{tx('hesaplanan', 'calculated')} {money(l.calculated, l.currency)}</p>
                            )}
                          </td>
                        </tr>
                      )
                    }} />
                </table>
              </Card>
            )
          })}
        </div>
      )}

      {lines.length > 0 && (
        <div className="sticky bottom-0 -mx-3 md:-mx-4 -mb-3 md:-mb-4 mt-4 bg-white border-t border-hairline px-4 md:px-6 py-3 flex flex-wrap items-center gap-3">
          <div className="text-sm">
            <b>{chosen.length}</b> {tx('satır seçili', 'lines selected')}
            {Object.keys(totals).length > 0 && <> · {Object.entries(totals).map(([c, v]) => money(v, c)).join(' · ')} <span className="text-muted">+ {tx('KDV', 'VAT')}</span></>}
          </div>
          {invalid.length > 0 && <span className="text-sm text-red-600">{tx(`${invalid.length} satırın tutarı eksik`, `${invalid.length} lines have no amount`)}</span>}
          {!loading && chosen.length === 0 && <span className="text-sm text-gray-600">{tx('Devam etmek için en az bir sipariş satırı seçin.', 'Select at least one order line to continue.')}</span>}
          <div className="ml-auto flex gap-2">
            {canConfirm ? (
              <>
                <span className="text-sm self-center">{tx(`${monthLabel(period, lang)} için ${chosen.length} sipariş oluşturulsun mu?`, `Create ${chosen.length} orders for ${monthLabel(period, lang)}?`)}</span>
                <Button variant="ghost" onClick={() => setConfirming(false)} disabled={running}>{tx('Vazgeç', 'Cancel')}</Button>
                <Button onClick={run} disabled={running}>{running ? tx('Oluşturuluyor…', 'Creating…') : tx('Evet, borçlandır', 'Yes, bill')}</Button>
              </>
            ) : (
              <Button onClick={() => setConfirming(true)} disabled={loading || running || chosen.length === 0 || invalid.length > 0}>{tx('Önizle', 'Preview')}</Button>
            )}
          </div>
        </div>
      )}
    </>
  )
}
