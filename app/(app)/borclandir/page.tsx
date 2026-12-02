'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { INVOICE_LABEL, TINT, money, monthLabel, num, parseAmount, periodOf } from '@/lib/format'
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

const GROUPS: { status: Line['status']; title: string; help: string; tone: 'green' | 'red' | 'amber' | 'gray' }[] = [
  { status: 'ready', title: 'Borçlandırılacak', help: 'Tutarı 1’den az olanlar varsayılan olarak seçili değil.', tone: 'green' },
  { status: 'missing_spend', title: 'Harcaması girilmemiş reklam hizmetleri', help: 'Reklamcı harcamayı girince burada hazır olur. İsterseniz tutar yazıp şimdi borçlandırabilirsiniz.', tone: 'red' },
  { status: 'legacy_billed', title: "Sheets'ten zaten borçlandırılmış", help: 'Bu müşteri + hizmet + ay için eski sistemden gelen bir sipariş var. Tekrar borçlandırmak için seçin.', tone: 'amber' },
  { status: 'billed', title: 'Bu ay borçlandırılmış', help: 'Aynı abonelik aynı ay için ikinci kez borçlandırılamaz.', tone: 'gray' },
]

export default function BillingPage() {
  const supabase = useMemo(() => createClient(), [])
  // Ay bitip harcamalar girildikten sonra borçlandırılır: varsayılan geçen ay.
  const [period, setPeriod] = useState(periodOf(new Date(), -1))
  const [lines, setLines] = useState<Line[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [amounts, setAmounts] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)

  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    supabase.rpc('billing_preview', { p_period: period }).then(({ data, error }) => {
      if (!live) return
      setLoading(false)
      if (error) { setMessage({ tone: 'red', text: error.message }); return }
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

  function toggle(id: number, on: boolean) {
    setSelected(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
  }

  async function run() {
    setRunning(true)
    setMessage(null)
    const payload = chosen.map(l => ({ subscription_id: l.subscription_id, amount: amountOf(l) }))
    const { data, error } = await supabase.rpc('run_billing', { p_period: period, p_lines: payload })
    setRunning(false)
    setConfirming(false)
    if (error) { setMessage({ tone: 'red', text: error.message }); return }
    setLoading(true)
    setMessage({ tone: 'green', text: `${data} sipariş oluşturuldu. Reklam harcamaları kilitlendi, müşteri avansları yeni siparişlere dağıtıldı.` })
    setReload(r => r + 1)
  }

  return (
    <>
      <PageHeader title="Aylık Borçlandır" subtitle="Seçilen ayın aboneliklerinden sipariş oluşturur. Hiçbir şey otomatik borçlandırılmaz.">
        <PeriodPicker value={period} onChange={p => { setLoading(true); setMessage(null); setPeriod(p) }} />
      </PageHeader>

      {message && <div className="mb-4"><Notice tone={message.tone}>{message.text}</Notice></div>}

      {loading ? <Card><Empty>Yükleniyor…</Empty></Card> : lines.length === 0 ? (
        <Card><Empty>{monthLabel(period)} için çalışan abonelik yok.</Empty></Card>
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
                  <h2 className="text-sm font-semibold">{g.title}</h2>
                  <Badge tone={g.tone}>{rows.length}</Badge>
                  <p className="text-xs text-muted w-full sm:w-auto sm:ml-2">{g.help}</p>
                </div>
                <table className="w-full text-sm min-w-[860px]">
                  <thead className="text-xs text-left text-ink" style={{ background: TINT.billing }}>
                    <tr>
                      <th className="pl-4 py-2 w-8">
                        {selectable && (
                          <input type="checkbox" aria-label="Hepsini seç" checked={allOn}
                            onChange={e => rows.forEach(r => toggle(r.subscription_id, e.target.checked))} />
                        )}
                      </th>
                      <th className="px-3 py-2 font-semibold">Müşteri / hizmet</th>
                      <th className="px-3 py-2 font-semibold">Sorumlu</th>
                      <th className="px-3 py-2 font-semibold">Fatura</th>
                      <th className="px-3 py-2 font-semibold text-right">Harcama</th>
                      <th className="px-3 py-2 font-semibold text-right w-44">Tutar (KDV hariç)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(l => {
                      const on = selected.has(l.subscription_id)
                      const a = amountOf(l)
                      const changed = amounts[l.subscription_id] !== undefined
                      return (
                        <tr key={l.subscription_id} className={`border-t border-hairline ${!on && selectable ? 'text-muted' : ''}`}>
                          <td className="pl-4 py-2">
                            {selectable && (
                              <input type="checkbox" aria-label={`${l.company} seç`} checked={on}
                                onChange={e => toggle(l.subscription_id, e.target.checked)} />
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <p className="font-medium text-ink">{l.company}</p>
                            <p className="text-xs text-muted">
                              {l.service}
                              {l.starts_this_month && <> · <span className="text-sky-700">bu ay başladı</span></>}
                              {l.note && <> · <span className="text-amber-700">{l.note}</span></>}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-xs">{l.responsible ?? '—'}</td>
                          <td className="px-3 py-2 text-xs whitespace-nowrap">{INVOICE_LABEL[l.invoice_type]}</td>
                          <td className="px-3 py-2 text-right tabular text-xs">
                            {l.kind === 'ads' ? (l.spend === null ? <span className="text-red-600">girilmedi</span> : money(l.spend, l.spend_currency ?? l.currency)) : ''}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {g.status === 'billed' ? <span className="tabular">{money(l.amount, l.currency)}</span> : (
                              <div className="flex items-center justify-end gap-1.5">
                                <span className="text-xs text-muted">{l.currency}</span>
                                <input inputMode="decimal" aria-label={`${l.company} tutar`}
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
                              <p className="text-[11px] text-muted mt-0.5">hesaplanan {money(l.calculated, l.currency)}</p>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </Card>
            )
          })}
        </div>
      )}

      {lines.length > 0 && (
        <div className="sticky bottom-0 -mx-4 md:-mx-6 -mb-4 md:-mb-6 mt-4 bg-white border-t border-hairline px-4 md:px-6 py-3 flex flex-wrap items-center gap-3">
          <div className="text-sm">
            <b>{chosen.length}</b> satır seçili
            {Object.keys(totals).length > 0 && <> · {Object.entries(totals).map(([c, v]) => money(v, c)).join(' · ')} <span className="text-muted">+ KDV</span></>}
          </div>
          {invalid.length > 0 && <span className="text-sm text-red-600">{invalid.length} satırın tutarı eksik</span>}
          <div className="ml-auto flex gap-2">
            {confirming ? (
              <>
                <span className="text-sm self-center">{monthLabel(period)} için {chosen.length} sipariş oluşturulsun mu?</span>
                <Button variant="ghost" onClick={() => setConfirming(false)} disabled={running}>Vazgeç</Button>
                <Button onClick={run} disabled={running}>{running ? 'Oluşturuluyor…' : 'Evet, borçlandır'}</Button>
              </>
            ) : (
              <Button onClick={() => setConfirming(true)} disabled={chosen.length === 0 || invalid.length > 0}>Borçlandır</Button>
            )}
          </div>
        </div>
      )}
    </>
  )
}
