'use client'

import { useState } from 'react'
import { Card } from '@/components/ui'
import { money, monthLabel } from '@/lib/format'
import { useLang } from '@/lib/i18n'

type Slice = { label: string; value: number; color: string }

export function DashboardPie({ title, slices, currency, message }: {
  title: string; slices: Slice[]; currency: string; message?: string
}) {
  const { lang, tx } = useLang()
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0)
  let position = 0
  const positive = slices.filter(slice => slice.value > 0)
  const stops = []
  for (const slice of positive) {
    const start = position
    position += slice.value / total * 100
    stops.push(`${slice.color} ${start}% ${position}%`)
  }
  const background = stops.length > 1 ? `conic-gradient(${stops.join(', ')})` : positive[0]?.color ?? 'color-mix(in srgb, #f3f0eb var(--tm), transparent)'
  const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 1 })
  return <Card className="h-full p-4">
    <h3 className="text-sm font-medium">{title}</h3>
    <div className="mt-4 flex flex-wrap items-center gap-4 sm:flex-nowrap">
      <div aria-hidden="true" className="grid size-24 shrink-0 place-items-center rounded-full" style={{ background }}>
        <div className="size-14 rounded-full bg-white" />
      </div>
      <ul className="min-w-0 flex-1 space-y-2 text-xs">
        {slices.map(slice => <li key={slice.label} className="flex items-start gap-2">
          <span className="mt-1 size-2 shrink-0 rounded-full" style={{ background: slice.color }} />
          <span className="min-w-0">{slice.label}<small className="mt-0.5 block text-xs tabular text-gray-600">
            {money(slice.value, currency, false)} {total > 0 && slice.value >= 0 ? `· ${percent.format(slice.value / total)}` : ''}
          </small></span>
        </li>)}
      </ul>
    </div>
    {(message || !total) && <p className="mt-3 text-xs text-gray-600">{message ?? tx('Bu dönemde veri yok.', 'No data in this period.')}</p>}
  </Card>
}

export function DashboardArea({ title, color, points, currency, compact = false }: {
  title: string; color: string; points: { period: string; value: number | null }[]; currency: string; compact?: boolean
}) {
  const { lang, tx } = useLang()
  const [active, setActive] = useState<number | null>(null)
  const width = 360
  const height = 108
  const inset = 6
  const high = Math.max(0, ...points.map(point => point.value ?? 0))
  const low = Math.min(0, ...points.map(point => point.value ?? 0))
  const x = (index: number) => points.length === 1 ? width / 2 : inset + index / Math.max(1, points.length - 1) * (width - inset * 2)
  const y = (value: number) => inset + (high - value) / (high - low || 1) * (height - inset * 2)
  const segments: { x: number; y: number }[][] = []
  points.forEach((point, index) => {
    if (point.value === null) return
    if (index === 0 || points[index - 1].value === null) segments.push([])
    segments.at(-1)?.push({ x: x(index), y: y(point.value) })
  })
  const latest = points.reduce((index, point, current) => point.value === null ? index : current, -1)
  const selectedIndex = active !== null && active < points.length ? active : latest
  const selected = points[selectedIndex]
  const tickCount = Math.min(4, points.length)
  const ticks = Array.from({ length: tickCount }, (_, index) => points[Math.round(index * (points.length - 1) / Math.max(1, tickCount - 1))])

  return <Card className="p-4">
    <div className="flex flex-wrap items-start justify-between gap-1">
      <h3 className="text-sm font-medium">{title}</h3>
      {selected && <p aria-live="polite" className="text-right text-xs text-gray-600">{monthLabel(selected.period, lang)} · <span className="tabular">{selected.value === null ? tx('Kayıt yok', 'No record') : money(selected.value, currency, false)}</span></p>}
    </div>
    {points.length ? <>
      <svg className={`mt-3 block w-full ${compact ? 'h-24' : ''}`} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio={compact ? 'none' : undefined} role="img" aria-label={title}
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect()
          const relative = (event.clientX - bounds.left) / bounds.width
          setActive(Math.max(0, Math.min(points.length - 1, Math.round(relative * (points.length - 1)))))
        }} onPointerLeave={() => setActive(null)}>
        <line x1={inset} x2={width - inset} y1={y(0)} y2={y(0)} stroke="#ede9e3" strokeDasharray="4 4" />
        {segments.map(segment => {
          const first = segment[0]
          const last = segment[segment.length - 1]
          const line = segment.map(point => `${point.x},${point.y}`).join(' ')
          return <g key={first.x}>{segment.length > 1 ? <>
            <polygon points={`${first.x},${y(0)} ${line} ${last.x},${y(0)}`} fill={color} fillOpacity=".15" />
            <polyline points={line} stroke={color} strokeWidth="2" strokeLinejoin="round" fill="none" vectorEffect="non-scaling-stroke" />
          </> : <line x1={first.x} x2={first.x} y1={first.y - 2} y2={first.y + 2} stroke={color} strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}</g>
        })}
        {selected && selected.value !== null && <line x1={x(selectedIndex)} x2={x(selectedIndex)} y1={y(selected.value)} y2={y(selected.value) + .01}
          stroke={color} strokeWidth="7" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="flex justify-between text-xs text-muted">{ticks.map(point => <span key={point.period}>{monthLabel(point.period, lang)}</span>)}</div>
    </> : <p className="mt-5 text-xs text-gray-600">{tx('Bu dönemde veri yok.', 'No data in this period.')}</p>}
  </Card>
}
