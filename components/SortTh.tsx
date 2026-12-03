'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { th } from '@/components/ui'

// Click a column header to sort: first click descending for numbers and dates, ascending for
// text; click again to flip. Numbers compare as numbers, dates as ISO strings, text in Turkish order.

export type SortState<K extends string> = { key: K; dir: 'asc' | 'desc' }

export function useSort<K extends string>(initial: SortState<K>) {
  const [sort, setSort] = useState(initial)
  const toggle = (key: K, firstDir: 'asc' | 'desc' = 'desc') =>
    setSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: firstDir })
  return { sort, toggle }
}

export function compare(a: unknown, b: unknown): number {
  const empty = (v: unknown) => v === null || v === undefined || v === ''
  if (empty(a) && empty(b)) return 0
  if (empty(a)) return 1          // empty values last whatever the direction
  if (empty(b)) return -1
  const na = Number(a), nb = Number(b)
  if (typeof a !== 'string' || (!Number.isNaN(na) && !Number.isNaN(nb) && /^-?[\d.]+$/.test(String(a)) && /^-?[\d.]+$/.test(String(b)))) return na - nb
  return String(a).localeCompare(String(b), 'tr')
}

export function sortRows<T, K extends string>(rows: T[], sort: SortState<K>, value: (r: T, k: K) => unknown): T[] {
  const sign = sort.dir === 'asc' ? 1 : -1
  return [...rows].sort((x, y) => {
    const a = value(x, sort.key), b = value(y, sort.key)
    const emptyA = a === null || a === undefined || a === '', emptyB = b === null || b === undefined || b === ''
    if (emptyA || emptyB) return compare(a, b)   // keep empties at the bottom
    return sign * compare(a, b)
  })
}

export function SortTh<K extends string>({ k, sort, onSort, children, align = 'left', firstDir = 'desc', className = th }: {
  k: K; sort: SortState<K>; onSort: (k: K, firstDir?: 'asc' | 'desc') => void; children: React.ReactNode
  align?: 'left' | 'right' | 'center'; firstDir?: 'asc' | 'desc'; className?: string
}) {
  const on = sort.key === k
  const Icon = !on ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th className={`${className} ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : ''}`} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => onSort(k, firstDir)} className={`inline-flex items-center gap-1 hover:text-brand print:text-inherit ${on ? 'text-brand' : ''}`}>
        {children}<Icon size={12} aria-hidden="true" className={on ? 'print:hidden' : 'opacity-40 print:hidden'} />
      </button>
    </th>
  )
}
