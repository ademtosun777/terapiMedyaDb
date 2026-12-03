'use client'

import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { monthLabel, shiftPeriod } from '@/lib/format'
import { useLang } from '@/lib/i18n'

// Shared pieces in Bondlio's look: white rounded-2xl cards with a warm border,
// bold titles, orange primary buttons, pastel table headers.

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div>
        <h1 className="text-xl font-bold text-ink">{title}</h1>
        {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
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

export function Stat({ label, value, hint, tone, tint }: {
  label: string; value: React.ReactNode; hint?: string; tone?: 'red' | 'green' | 'orange'; tint?: string
}) {
  const color = tone === 'red' ? '#EF4444' : tone === 'green' ? '#16A34A' : tone === 'orange' ? '#E8673A' : undefined
  return (
    <div className="bg-white rounded-2xl p-4 border border-line" style={{ background: tint }}>
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="text-xl font-bold mt-1 tabular text-ink" style={{ color }}>{value}</p>
      {hint && <p className="text-[11px] text-muted mt-1">{hint}</p>}
    </div>
  )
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

export function PeriodPicker({ value, onChange }: { value: string; onChange: (p: string) => void }) {
  const { lang, tx } = useLang()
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
      style={solid ? { background: c, color: '#fff' } : { background: `${c}1f`, color: c }}>
      {children}
    </span>
  )
}

export function Notice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'green'; children: React.ReactNode }) {
  const c = tone === 'red' ? { background: '#FEF2F2', color: '#EF4444', border: '1px solid #FECACA' }
    : tone === 'green' ? { background: '#F0FDF4', color: '#166534', border: '1px solid #BBF7D0' }
    : { background: '#FFFBEB', color: '#92400E', border: '1px solid #FDE68A' }
  return <div className="px-4 py-3 rounded-xl text-sm" style={c}>{children}</div>
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-8 text-center text-xs text-muted">{children}</p>
}

/** Table header row in the page's pastel tint. */
export function THead({ tint, color = '#4A4A4A', children }: { tint: string; color?: string; children: React.ReactNode }) {
  return <thead><tr className="text-left text-xs" style={{ background: tint, color }}>{children}</tr></thead>
}
export const th = 'px-3 py-2.5 text-left text-xs font-semibold'

/** Inputs and selects, Bondlio style. */
export const field = 'px-3 py-2 rounded-xl text-sm outline-none bg-bg border border-line text-ink focus:border-brand'

/** Popup window with a tinted title bar, Bondlio style. Clicking outside closes it. */
export function Modal({ title, icon, tint = '#f7ede4', onClose, footer, wide, children }: {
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
