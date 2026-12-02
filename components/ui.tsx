'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { monthLabel, shiftPeriod } from '@/lib/format'

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        {subtitle && <p className="text-sm text-muted mt-0.5">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`bg-white rounded-xl border border-line ${className}`}>{children}</div>
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: 'red' | 'green' }) {
  const color = tone === 'red' ? 'text-red-600' : tone === 'green' ? 'text-emerald-700' : ''
  return (
    <Card className="p-4">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className={`text-xl font-semibold mt-1 tabular ${color}`}>{value}</p>
      {hint && <p className="text-xs text-muted mt-1">{hint}</p>}
    </Card>
  )
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' }
export function Button({ variant = 'primary', className = '', ...p }: BtnProps) {
  const v = variant === 'primary'
    ? 'bg-brand text-white hover:opacity-90'
    : variant === 'danger'
      ? 'bg-red-600 text-white hover:opacity-90'
      : 'bg-white border border-line hover:bg-bg'
  return <button {...p} className={`px-3.5 py-2 rounded-lg text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed ${v} ${className}`} />
}

export function PeriodPicker({ value, onChange }: { value: string; onChange: (p: string) => void }) {
  return (
    <div className="flex items-center bg-white border border-line rounded-lg">
      <button aria-label="Önceki ay" className="p-2 hover:bg-bg rounded-l-lg" onClick={() => onChange(shiftPeriod(value, -1))}>
        <ChevronLeft size={16} />
      </button>
      <span className="px-2 text-sm font-medium min-w-28 text-center">{monthLabel(value)}</span>
      <button aria-label="Sonraki ay" className="p-2 hover:bg-bg rounded-r-lg" onClick={() => onChange(shiftPeriod(value, 1))}>
        <ChevronRight size={16} />
      </button>
    </div>
  )
}

const BADGE = {
  gray: 'bg-gray-100 text-gray-600',
  red: 'bg-red-50 text-red-700',
  amber: 'bg-amber-50 text-amber-700',
  green: 'bg-emerald-50 text-emerald-700',
  blue: 'bg-sky-50 text-sky-700',
}
export function Badge({ tone = 'gray', children }: { tone?: keyof typeof BADGE; children: React.ReactNode }) {
  return <span className={`inline-block px-2 py-0.5 rounded-md text-xs font-medium whitespace-nowrap ${BADGE[tone]}`}>{children}</span>
}

export function Notice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'green'; children: React.ReactNode }) {
  const c = tone === 'red' ? 'bg-red-50 border-red-200 text-red-700'
    : tone === 'green' ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
    : 'bg-amber-50 border-amber-200 text-amber-800'
  return <div className={`px-4 py-3 rounded-lg border text-sm ${c}`}>{children}</div>
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-10 text-center text-sm text-muted">{children}</p>
}
