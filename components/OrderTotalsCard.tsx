'use client'

import { useEffect, useMemo, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { FilterSelect } from '@/components/FilterSelect'
import { Card, field } from '@/components/ui'
import { money } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'

type Totals = { currency: string; total: number; subtotal: number; remaining: number | null; cost: number }

/** All orders converted to one currency at the latest rate, with its own currency picker. */
export function OrderTotalsCard({ from, to, entity, rates, finance, className = '' }: {
  from: string | null; to: string | null; entity: string
  rates: { currency: string; rate_try: number | string }[] | null | undefined; finance: boolean; className?: string
}) {
  const supabase = useMemo(() => createClient(), [])
  const { tx } = useLang()
  const [currency, setCurrency] = useState('TRY')
  const [result, setResult] = useState<{ key: string; rows: Totals[] } | null>(null)
  const key = JSON.stringify([from, to, entity])

  useEffect(() => {
    let live = true
    supabase.rpc('orders_totals_by_currency', {
      p_from: from, p_to: to, p_entity: entity ? Number(entity) : null, p_service: null, p_status: null, p_q: null, p_currency: null,
    }).then(({ data }) => { if (live) setResult({ key, rows: (data as Totals[]) ?? [] }) })
    return () => { live = false }
  }, [from, to, entity, key, supabase])

  const tryRate = (code: string) => code === 'TRY' ? 1 : Number(rates?.find(rate => rate.currency === code)?.rate_try) || null
  const rows = result?.key === key ? result.rows : null
  const target = tryRate(currency)
  const missing = !rows || !target || rows.some(row => !tryRate(row.currency))
  const sum = (pick: (row: Totals) => number) => (rows ?? []).reduce((acc, row) => acc + pick(row) * (tryRate(row.currency) ?? 0), 0) / (target ?? 1)
  const show = (value: number) => missing ? '—' : money(value, currency, false)
  const subtotal = sum(row => Number(row.subtotal))
  const cost = sum(row => Number(row.cost))
  const profit = subtotal - cost
  const codes = ['TRY', ...(rates ?? []).map(rate => rate.currency).filter(code => code !== 'TRY')]

  return <Card className={`p-4 ${className}`}>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <ClipboardList size={16} className="text-brand" aria-hidden="true" />
      <p className="text-sm font-semibold">{tx('Siparişler · toplam (güncel kur)', 'Orders · total (latest rate)')}</p>
      <FilterSelect className={`${field} ml-auto w-28`} value={currency} onChange={setCurrency} aria-label={tx('Para birimi', 'Currency')}>
        {codes.map(code => <option key={code}>{code}</option>)}
      </FilterSelect>
    </div>
    <div className="grid grid-cols-2 gap-x-3 gap-y-2">
      {([
        [tx('Toplam (KDV dahil)', 'Total (incl. VAT)'), sum(row => Number(row.total)), 'text-ink'],
        [tx('KDV hariç', 'Excl. VAT'), subtotal, 'text-ink'],
        [tx('Kalan', 'Open'), sum(row => Number(row.remaining ?? 0)), 'text-orange-800'],
        ...(finance ? [
          [tx('Maliyet', 'Cost'), cost, 'text-[#2f80d8]'],
          [tx('Kâr', 'Profit'), profit, profit < 0 ? 'text-red-700' : 'text-green-700'],
        ] : []),
      ] as [string, number, string][]).map(([label, value, tone]) => <div key={label}>
        <p className="text-xs text-gray-600">{label}</p>
        <p className={`mt-0.5 text-base font-bold tabular ${tone}`}>{show(value)}</p>
      </div>)}
    </div>
  </Card>
}
