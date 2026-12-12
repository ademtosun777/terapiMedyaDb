'use client'

import { useCallback, useEffect, useSyncExternalStore } from 'react'

// Turkish / English, like Bondlio: the choice is kept in this browser and switched from the header.

export type Lang = 'tr' | 'en'

const KEY = 'terapi_lang'
const EVENT = 'terapi-lang'

function read(): Lang {
  try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'tr' } catch { return 'tr' }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb)
  window.addEventListener('storage', cb)
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb) }
}

export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l) } catch { /* private mode: keep for this page only */ }
  window.dispatchEvent(new Event(EVENT))
}

// English names of services and definition lists (lookups.name_en, services.name_en), loaded once on first English use.
let names: Map<string, string> | null = null
let namesLoading = false
let namesVersion = 0
const namesListeners = new Set<() => void>()
function subscribeNames(cb: () => void) { namesListeners.add(cb); return () => { namesListeners.delete(cb) } }
function loadNames() {
  if (names || namesLoading) return
  namesLoading = true
  void import('@/lib/supabase/client').then(async ({ createClient }) => {
    const supabase = createClient()
    const [services, lookups] = await Promise.all([
      supabase.from('services').select('name,name_en').not('name_en', 'is', null),
      supabase.from('lookups').select('name,name_en').not('name_en', 'is', null),
    ])
    const next = new Map<string, string>()
    for (const row of [...(lookups.data ?? []), ...(services.data ?? [])]) if (row.name_en) next.set(row.name, row.name_en)
    names = next
    namesVersion++
    namesListeners.forEach(cb => cb())
  }).finally(() => { namesLoading = false })
}

/** lang, setLang, tx('Türkçe', 'English') and tn(name): English name of a service or definition when the language is English. */
export function useLang() {
  const lang = useSyncExternalStore(subscribe, read, () => 'tr' as Lang)
  const version = useSyncExternalStore(subscribeNames, () => namesVersion, () => 0)
  const tx = useCallback((tr: string, en: string) => (lang === 'en' ? en : tr), [lang])
  useEffect(() => { if (lang === 'en') loadNames() }, [lang])
  const tn = useCallback((name: string | null | undefined) => {
    void version
    if (!name) return name ?? ''
    return lang === 'en' ? names?.get(name) ?? name : name
  }, [lang, version])
  return { lang, setLang, tx, tn }
}

export function DocumentLanguage() {
  const { lang } = useLang()
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  return null
}

export const locale = (lang: Lang) => (lang === 'en' ? 'en-GB' : 'tr-TR')

export function formatCalendarDate(value: string) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  return parts ? parts[3] + '.' + parts[2] + '.' + parts[1] : ''
}

export function fmtDate(d: string | null | undefined, _lang: Lang) {
  void _lang
  return d ? formatCalendarDate(d) || '—' : '—'
}
