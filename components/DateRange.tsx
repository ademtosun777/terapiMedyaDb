'use client'

import { DateInput } from '@/components/DateInput'

import { useLang } from '@/lib/i18n'
import { periodOf, shiftPeriod } from '@/lib/format'
import { PeriodPicker, field } from '@/components/ui'

// One date filter for every list: Tümü, Son 1 yıl, Son 6 ay, Son 3 ay, Aylık (year + month), Özel aralık.

export type RangeKind = 'all' | '1y' | '6m' | '3m' | 'month' | 'custom'
export type Range = { kind: RangeKind; month: string; from: string; to: string }

export const defaultRange = (kind: RangeKind = 'all'): Range => ({ kind, month: periodOf(), from: '', to: '' })

const iso = (d: Date) => d.toLocaleDateString('sv-SE')
const monthEnd = (p: string) => { const d = new Date(shiftPeriod(p, 1)); d.setDate(d.getDate() - 1); return iso(d) }

/** The [from, to] dates (null = open) a range stands for. */
export function rangeDates(r: Range): { from: string | null; to: string | null } {
  const now = periodOf()
  switch (r.kind) {
    case '1y': return { from: shiftPeriod(now, -11), to: null }
    case '6m': return { from: shiftPeriod(now, -5), to: null }
    case '3m': return { from: shiftPeriod(now, -2), to: null }
    case 'month': return { from: r.month, to: monthEnd(r.month) }
    case 'custom': return { from: r.from || null, to: r.to || null }
    default: return { from: null, to: null }
  }
}

export function DateRangeFilter({ value, onChange, allLabel, compact = false }: {
  value: Range; onChange: (r: Range) => void; allLabel?: [string, string]; compact?: boolean
}) {
  const { tx } = useLang()
  const opts: [RangeKind, string, string][] = [
    ['all', allLabel?.[0] ?? 'Tümü', allLabel?.[1] ?? 'All'], ['1y', 'Son 1 yıl', 'Last year'],
    ['6m', 'Son 6 ay', 'Last 6 months'], ['3m', 'Son 3 ay', 'Last 3 months'],
    ['month', 'Aylık', 'Monthly'], ['custom', 'Özel', 'Custom'],
  ]
  return (
    <div className="flex flex-wrap items-center gap-2">
      {compact ? <select className={field} value={value.kind} aria-label={tx('Tarih aralığı', 'Date range')}
        onChange={e => onChange({ ...value, kind: e.target.value as RangeKind })}>
        {opts.map(([key, tr, en]) => <option key={key} value={key}>{tx(tr, en)}</option>)}
      </select> : <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-white border border-line">
        {opts.map(([k, tr, en]) => (
          <button key={k} type="button" onClick={() => onChange({ ...value, kind: k })} className="px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap"
            style={value.kind === k ? { background: '#E8673A', color: '#fff' } : { color: '#4A4A4A' }}>{tx(tr, en)}</button>
        ))}
      </div>}
      {value.kind === 'month' && <PeriodPicker value={value.month} onChange={m => onChange({ ...value, month: m })} />}
      {value.kind === 'custom' && (
        <div className="flex items-center gap-1.5 text-xs">
          <DateInput value={value.from} onChange={e => onChange({ ...value, from: e.target.value })} className={field} aria-label={tx('Başlangıç', 'From')} />
          <span className="text-muted">–</span>
          <DateInput value={value.to} onChange={e => onChange({ ...value, to: e.target.value })} className={field} aria-label={tx('Bitiş', 'To')} />
        </div>
      )}
    </div>
  )
}
