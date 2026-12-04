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
  const background = stops.length > 1 ? `conic-gradient(${stops.join(', ')})` : positive[0]?.color ?? '#f3f0eb'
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
            {money(slice.value, currency)} {total > 0 && slice.value >= 0 ? `· ${percent.format(slice.value / total)}` : ''}
          </small></span>
        </li>)}
      </ul>
    </div>
    {(message || !total) && <p className="mt-3 text-xs text-gray-600">{message ?? tx('Bu dönemde veri yok.', 'No data in this period.')}</p>}
  </Card>
}

export function DashboardArea({ title, color, points, currency }: {
  title: string; color: string; points: { period: string; value: number }[]; currency: string
}) {
  const { lang, tx } = useLang()
  const [active, setActive] = useState<number | null>(null)
  const width = 360
  const height = 108
  const inset = 6
  const high = Math.max(0, ...points.map(point => point.value))
  const low = Math.min(0, ...points.map(point => point.value))
  const x = (index: number) => points.length === 1 ? width / 2 : inset + index / Math.max(1, points.length - 1) * (width - inset * 2)
  const y = (value: number) => inset + (high - value) / (high - low || 1) * (height - inset * 2)
  const line = points.map((point, index) => `${x(index)},${y(point.value)}`).join(' ')
  const area = points.length > 1 ? `${x(0)},${y(0)} ${line} ${x(points.length - 1)},${y(0)}` : ''
  const selected = points[active ?? points.length - 1] ?? points.at(-1)
  const tickCount = Math.min(4, points.length)
  const ticks = Array.from({ length: tickCount }, (_, index) => points[Math.round(index * (points.length - 1) / Math.max(1, tickCount - 1))])

  return <Card className="p-4">
    <div className="flex flex-wrap items-start justify-between gap-1">
      <h3 className="text-sm font-medium">{title}</h3>
      {selected && <p aria-live="polite" className="text-right text-xs text-gray-600">{monthLabel(selected.period, lang)} · <span className="tabular">{money(selected.value, currency)}</span></p>}
    </div>
    {points.length ? <>
      <svg className="mt-3 block w-full" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}
        onPointerMove={event => {
          const bounds = event.currentTarget.getBoundingClientRect()
          const relative = (event.clientX - bounds.left) / bounds.width
          setActive(Math.max(0, Math.min(points.length - 1, Math.round(relative * (points.length - 1)))))
        }} onPointerLeave={() => setActive(null)}>
        <line x1={inset} x2={width - inset} y1={y(0)} y2={y(0)} stroke="#ede9e3" strokeDasharray="4 4" />
        {area && <polygon points={area} fill={color} fillOpacity=".15" />}
        <polyline points={line} stroke={color} strokeWidth="2" strokeLinejoin="round" fill="none" />
        {selected && <circle cx={x(points.indexOf(selected))} cy={y(selected.value)} r="4" fill={color} />}
      </svg>
      <div className="flex justify-between text-xs text-muted">{ticks.map(point => <span key={point.period}>{monthLabel(point.period, lang)}</span>)}</div>
    </> : <p className="mt-5 text-xs text-gray-600">{tx('Bu dönemde veri yok.', 'No data in this period.')}</p>}
  </Card>
}
