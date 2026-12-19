'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Building2, ClipboardList, Search, UserRound, UsersRound, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useLang } from '@/lib/i18n'

type Hit = { key: string; href: string; label: string; detail: string; kind: 'customer' | 'contact' | 'order' | 'team' }
const ICON = { customer: Building2, contact: UserRound, order: ClipboardList, team: UsersRound }

/** Top-bar search: customers, contacts, order numbers and team members. Ctrl+K focuses it. */
export function GlobalSearch() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const { tx } = useLang()
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); input.current?.focus(); input.current?.select() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) return
    let cancelled = false
    const timer = setTimeout(async () => {
      const like = `%${term.replace(/[%_,()#]/g, ' ').trim()}%`
      const orderId = Number(term.replace(/^#/, ''))
      const [companies, contacts, team, order] = await Promise.all([
        supabase.from('companies').select('id, name, legal_name').or(`name.ilike.${like},legal_name.ilike.${like}`).order('name').limit(6),
        supabase.from('contacts').select('id, full_name, phone').ilike('full_name', like).order('full_name').limit(5),
        supabase.from('team_members').select('id, full_name, firm').ilike('full_name', like).order('full_name').limit(4),
        Number.isSafeInteger(orderId) && orderId > 0
          ? supabase.from('orders').select('id, legacy_id, company_id').or(`legacy_id.eq.${orderId},id.eq.${orderId}`).limit(2)
          : Promise.resolve({ data: [] as { id: number; legacy_id: number | null; company_id: number }[] }),
      ])
      if (cancelled) return
      const list: Hit[] = []
      for (const o of order.data ?? []) list.push({ key: 'o' + o.id, kind: 'order', href: `/musteriler/${o.company_id}`, label: `#${o.legacy_id ?? o.id}`, detail: tx('Sipariş · cari kartı aç', 'Order · open account') })
      for (const c of companies.data ?? []) list.push({ key: 'c' + c.id, kind: 'customer', href: `/musteriler/${c.id}`, label: c.name, detail: c.legal_name ?? tx('Müşteri', 'Customer') })
      for (const c of contacts.data ?? []) list.push({ key: 'p' + c.id, kind: 'contact', href: `/yetkililer/${c.id}`, label: c.full_name, detail: c.phone ?? tx('Firma yetkilisi', 'Contact') })
      for (const m of team.data ?? []) list.push({ key: 't' + m.id, kind: 'team', href: `/rapor/maas/ekip-${m.id}`, label: m.full_name, detail: m.firm ?? 'Terapi Team' })
      setHits(list)
      setActive(0)
    }, 200)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [query, supabase, tx])

  function go(hit: Hit | undefined) {
    if (!hit) return
    setOpen(false)
    setQuery('')
    setHits(null)
    input.current?.blur()
    router.push(hit.href)
  }

  const shown = query.trim().length >= 2 ? hits : null
  return <div className="relative min-w-0 w-full max-w-md">
    <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
    <input ref={input} type="text" autoComplete="off" value={query} aria-label={tx('Genel arama', 'Search')}
      placeholder={tx('Müşteri, kişi, sipariş # veya personel ara…', 'Search customers, contacts, order # or team…')}
      className="w-full rounded-xl border border-line bg-bg py-2 pl-9 pr-14 text-sm outline-none focus:border-brand"
      onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
      onChange={event => { setQuery(event.target.value); setOpen(true); if (event.target.value.trim().length < 2) setHits(null) }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setActive(i => Math.min((shown?.length ?? 1) - 1, i + 1)) }
        else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(i => Math.max(0, i - 1)) }
        else if (event.key === 'Enter') { event.preventDefault(); go(shown?.[active]) }
        else if (event.key === 'Escape') { setQuery(''); setHits(null); input.current?.blur() }
      }} />
    {query ? <button type="button" aria-label={tx('Temizle', 'Clear')} onMouseDown={event => { event.preventDefault(); setQuery(''); setHits(null) }}
      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"><X size={15} /></button>
      : <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-line px-1.5 text-[10px] text-muted sm:block">Ctrl K</kbd>}
    {open && shown && <ul className="absolute left-0 right-0 top-full z-50 mt-1 max-h-96 overflow-y-auto rounded-xl border border-line bg-white p-1 shadow-lg">
      {shown.length === 0 && <li className="px-3 py-2 text-sm text-muted">{tx('Sonuç yok', 'No results')}</li>}
      {shown.map((hit, index) => {
        const Icon = ICON[hit.kind]
        return <li key={hit.key} onMouseDown={event => { event.preventDefault(); go(hit) }} onMouseEnter={() => setActive(index)}
          className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 ${index === active ? 'bg-brand-soft' : ''}`}>
          <Icon size={15} className="shrink-0 text-muted" aria-hidden="true" />
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">{hit.label}</span>
            <span className="block truncate text-xs text-muted">{hit.detail}</span></span>
        </li>
      })}
    </ul>}
  </div>
}
