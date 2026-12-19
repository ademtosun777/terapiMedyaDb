'use client'

import { useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { monthLabel, shiftPeriod } from '@/lib/format'
import { useLang } from '@/lib/i18n'

// Shared pieces in Bondlio's look: white rounded-2xl cards with a warm border,
// bold titles, orange primary buttons, pastel table headers.

const noop = () => () => {}

const subscribeWide = (callback: () => void) => {
  const query = window.matchMedia('(min-width: 1024px)')
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

/** Page title (and, on wide screens, the page's buttons) go into the top bar next to the menu button. */
export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  const slot = useSyncExternalStore(noop, () => document.getElementById('page-title'), () => null)
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia('(min-width: 1024px)').matches, () => false)
  const heading = <h1 className="flex min-w-0 shrink-0 items-center gap-1.5 text-lg leading-tight font-bold text-ink">
    <span className="truncate">{title}</span>
    {subtitle && wide && <span title={subtitle} aria-label={subtitle} className="cursor-help text-muted"><Info size={14} /></span>}
  </h1>
  if (slot && wide) return createPortal(<div className="flex min-w-0 flex-1 items-center gap-3">
    {heading}
    {children && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{children}</div>}
  </div>, slot)
  if (slot && !subtitle && !children) return createPortal(heading, slot)
  return (
    <>
      {slot && createPortal(heading, slot)}
      <div className="mb-3 flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          {!slot && heading}
          {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </>
  )
}

export function Card({ title, icon, action, tint, children, className = '' }: {
  title?: React.ReactNode; icon?: React.ReactNode; action?: React.ReactNode; tint?: string
  children: React.ReactNode; className?: string
}) {
  return (
    <div className={`bg-white rounded-2xl border border-line ${className}`}>
      {title && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 rounded-t-2xl border-b border-line" style={{ background: tint }}>
          {icon}
          <div className="text-sm font-semibold flex-1 text-ink">{title}</div>
          {action}
        </div>
      )}
      {children}
    </div>
  )
}

export function AccordionCard({ title, count, icon, action, tint, children }: {
  title: string; count: number | null; icon: React.ReactNode; action?: React.ReactNode
  tint?: string; children: React.ReactNode
}) {
  const { tx } = useLang()
  return <details className="group min-w-0 rounded-2xl border border-line bg-white">
    <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-2.5 group-open:rounded-b-none [&::-webkit-details-marker]:hidden"
      style={{ background: tint }}>
      {icon}
      <span className="flex-1">
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-gray-600">{count === null ? '…' : tx(`${count} öğe`, `${count} ${count === 1 ? 'item' : 'items'}`)}</span>
      </span>
      <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-gray-600 group-open:rotate-180" />
    </summary>
    <div className="border-t border-line">
      {action && <div className="flex flex-wrap justify-end gap-2 px-4 py-2">{action}</div>}
      {children}
    </div>
  </details>
}

export function Stat({ label, value, hint, tone, tint, textColor }: {
  label: string; value: React.ReactNode; hint?: string; tone?: 'red' | 'green' | 'orange'; tint?: string; textColor?: string
}) {
  const color = tone === 'red' ? 'var(--c-red)' : tone === 'green' ? 'var(--c-green)' : tone === 'orange' ? 'var(--brand)' : undefined
  return (
    <div className="bg-white rounded-2xl p-4 border border-line" style={{ background: tint }}>
      <p className="text-xs font-semibold text-muted" style={{ color: textColor }}>{label}</p>
      <p className="text-xl font-bold mt-1 tabular text-ink" style={{ color: textColor ?? color }}>{value}</p>
      {hint && <p className="text-[11px] text-muted mt-1" style={{ color: textColor }}>{hint}</p>}
    </div>
  )
}

type SummaryItem = { label: string; value: React.ReactNode; hint?: string; tone?: 'green' | 'orange' | 'red' }

export function SummaryStrip({ primary, title, items, tint, empty = '—' }: {
  primary: SummaryItem; title: string; items: SummaryItem[]; tint: string; empty?: string
}) {
  const tones = { green: 'text-green-700', orange: 'text-orange-800', red: 'text-red-700' }
  return <Card className="mb-3 grid overflow-hidden sm:grid-cols-[minmax(9rem,auto)_1fr]">
    <div className="border-b border-line px-4 py-3 sm:border-r sm:border-b-0" style={{ background: tint }}>
      <p className="text-xs font-semibold text-gray-600">{primary.label}</p>
      <p className="mt-1 text-xl font-bold tabular">{primary.value}</p>
      {primary.hint && <p className="mt-0.5 text-[11px] text-gray-600">{primary.hint}</p>}
    </div>
    <div className="min-w-0 px-4 py-3">
      <h2 className="text-xs font-semibold text-gray-600">{title}</h2>
      {items.length ? <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
        {items.map(item => <div key={item.label} className="border-l border-line pl-4 first:border-l-0 first:pl-0">
          <dt className="text-[11px] text-gray-600">{item.label}</dt>
          <dd className={`text-xl font-bold tabular ${item.tone ? tones[item.tone] : 'text-ink'}`}>{item.value}</dd>
          {item.hint && <dd className="text-[11px] text-gray-600">{item.hint}</dd>}
        </div>)}
      </dl> : <p className="mt-1 text-sm text-muted">{empty}</p>}
    </div>
  </Card>
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' }
export function Button({ variant = 'primary', className = '', ...p }: BtnProps) {
  const v = variant === 'primary'
    ? 'bg-brand text-white hover:opacity-90'
    : variant === 'danger'
      ? 'bg-red-500 text-white hover:opacity-90'
      : 'bg-white border border-line text-ink hover:bg-bg'
  return <button {...p} className={`px-4 py-2 rounded-xl text-sm font-semibold transition-opacity disabled:opacity-50 disabled:cursor-not-allowed ${v} ${className}`} />
}

export function PeriodPicker({ value, onChange, firstYear }: { value: string; onChange: (p: string) => void; firstYear?: number }) {
  const { lang, tx } = useLang()
  if (firstYear !== undefined) {
    const [year, month] = value.split('-')
    const currentMonth = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 7)
    const currentPeriod = `${currentMonth}-01`
    const earliest = Math.min(firstYear, Number(year))
    const latest = Math.max(Number(currentMonth.slice(0, 4)) + 1, Number(year))
    const formatter = new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { month: 'long', timeZone: 'UTC' })
    const arrowStyle = 'grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-[#854823] hover:bg-[#fae2d4] focus-visible:outline-2 focus-visible:outline-brand'
    return <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-line bg-white p-1 text-sm">
      <button type="button" aria-label={tx('Önceki ay', 'Previous month')} title={tx('Önceki ay', 'Previous month')}
        className={arrowStyle} onClick={() => onChange(shiftPeriod(value, -1))}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <select aria-label={tx('Ay', 'Month')} value={month} className="rounded-md bg-white px-2 py-1.5"
        onChange={event => onChange(`${year}-${event.target.value}-01`)}>
        {Array.from({ length: 12 }, (_, index) => {
          const code = String(index + 1).padStart(2, '0')
          return <option key={code} value={code}>{formatter.format(new Date(Date.UTC(2020, index, 1)))}</option>
        })}
      </select>
      <select aria-label={tx('Yıl', 'Year')} value={year} className="rounded-md border-l border-line bg-white px-2 py-1.5 tabular"
        onChange={event => onChange(`${event.target.value}-${month}-01`)}>
        {Array.from({ length: latest - earliest + 1 }, (_, index) => latest - index).map(item =>
          <option key={item} value={item}>{item}</option>)}
      </select>
      <button type="button" aria-label={tx('Sonraki ay', 'Next month')} title={tx('Sonraki ay', 'Next month')}
        className={arrowStyle} onClick={() => onChange(shiftPeriod(value, 1))}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      <button type="button" aria-pressed={value === currentPeriod} className="rounded-lg bg-brand-soft px-2.5 py-1.5 text-xs font-medium text-[#854823] hover:bg-[#fae2d4]"
        onClick={() => { if (value !== currentPeriod) onChange(currentPeriod) }}>{tx('Bu Ay', 'This Month')}</button>
    </div>
  }
  return (
    <div className="flex items-center bg-white border border-line rounded-xl">
      <button aria-label={tx('Önceki ay', 'Previous month')} className="p-2 hover:bg-bg rounded-l-xl" onClick={() => onChange(shiftPeriod(value, -1))}>
        <ChevronLeft size={16} />
      </button>
      <span className="px-2 text-sm font-semibold min-w-28 text-center">{monthLabel(value, lang)}</span>
      <button aria-label={tx('Sonraki ay', 'Next month')} className="p-2 hover:bg-bg rounded-r-xl" onClick={() => onChange(shiftPeriod(value, 1))}>
        <ChevronRight size={16} />
      </button>
    </div>
  )
}

/** Small pill, Bondlio style: tinted background in the colour, or solid. */
const PILL = { gray: '#9CA3AF', red: '#EF4444', amber: '#F59E0B', green: '#16A34A', blue: '#0EA5E9', brand: '#E8673A' }
export function Badge({ tone = 'gray', solid, children }: { tone?: keyof typeof PILL; solid?: boolean; children: React.ReactNode }) {
  const c = PILL[tone]
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap"
      style={solid ? { background: `color-mix(in srgb, ${c} var(--solid-mix), #fff)`, color: 'var(--on-brand)' } : { background: `color-mix(in srgb, ${c} 12%, transparent)`, color: `color-mix(in srgb, ${c} var(--solid-mix), #fff)` }}>
      {children}
    </span>
  )
}

export function Notice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'green'; children: React.ReactNode }) {
  const c = tone === 'red' ? { background: 'color-mix(in srgb, #FEF2F2 var(--tm), transparent)', color: 'var(--c-red)', border: '1px solid #FECACA' }
    : tone === 'green' ? { background: 'color-mix(in srgb, #F0FDF4 var(--tm), transparent)', color: 'color-mix(in srgb, #166534 var(--im), #fff)', border: '1px solid #BBF7D0' }
    : { background: 'color-mix(in srgb, #FFFBEB var(--tm), transparent)', color: 'color-mix(in srgb, #92400E var(--im), #fff)', border: '1px solid #FDE68A' }
  return <div className="px-4 py-3 rounded-xl text-sm" style={c}>{children}</div>
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-8 text-center text-xs text-muted">{children}</p>
}

/** Table header row in the page's pastel tint. */
export function THead({ tint, color = 'var(--ink)', children }: { tint: string; color?: string; children: React.ReactNode }) {
  return <thead><tr className="text-left text-xs" style={{ background: tint, color }}>{children}</tr></thead>
}
export const th = 'px-3 py-2.5 text-left text-xs'

/** Inputs and selects, Bondlio style. */
export const field = 'px-3 py-2 rounded-xl text-sm outline-none bg-bg border border-line text-ink focus:border-brand'

/** Popup window with a tinted title bar, Bondlio style. Clicking outside closes it. */
export function Modal({ title, icon, tint = 'color-mix(in srgb, #f7ede4 var(--tm), transparent)', onClose, footer, wide, children }: {
  title: React.ReactNode; icon?: React.ReactNode; tint?: string; onClose: () => void
  footer?: React.ReactNode; wide?: boolean; children: React.ReactNode
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 overflow-y-auto"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`bg-white rounded-2xl border border-line w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} my-8 shadow-lg`}>
        <div className="flex items-center gap-2 px-4 py-3 rounded-t-2xl border-b border-line" style={{ background: tint }}>
          {icon}
          <p className="text-sm font-semibold flex-1">{title}</p>
          <button onClick={onClose} aria-label="×" className="p-1 rounded-lg hover:bg-white/60 text-lg leading-none">×</button>
        </div>
        <div className="p-4 space-y-3">{children}</div>
        {footer && <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-line">{footer}</div>}
      </div>
    </div>
  )
}
