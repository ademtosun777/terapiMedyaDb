'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLang } from '@/lib/i18n'

/** "1–100 / 372" with previous / next, Bondlio style. page is 0-based. */
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  const { tx } = useLang()
  if (total <= size && page === 0) return null
  const pages = Math.max(1, Math.ceil(total / size))
  const from = total === 0 ? 0 : page * size + 1
  const to = Math.min(total, (page + 1) * size)
  const btn = 'p-1.5 rounded-lg border border-line bg-white hover:bg-bg disabled:opacity-40 disabled:cursor-not-allowed'
  return (
    <div className="flex items-center justify-end gap-2 px-3 py-2.5 text-xs text-muted">
      <span className="tabular">{from}–{to} / {total.toLocaleString('tr-TR')}</span>
      <button className={btn} disabled={page === 0} onClick={() => onPage(page - 1)} aria-label={tx('Önceki sayfa', 'Previous page')}><ChevronLeft size={14} /></button>
      <span className="tabular">{tx(`Sayfa ${page + 1} / ${pages}`, `Page ${page + 1} of ${pages}`)}</span>
      <button className={btn} disabled={page >= pages - 1} onClick={() => onPage(page + 1)} aria-label={tx('Sonraki sayfa', 'Next page')}><ChevronRight size={14} /></button>
    </div>
  )
}
