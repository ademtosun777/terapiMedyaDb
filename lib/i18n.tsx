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

/** lang, setLang and tx('Türkçe', 'English'). */
export function useLang() {
  const lang = useSyncExternalStore(subscribe, read, () => 'tr' as Lang)
  const tx = useCallback((tr: string, en: string) => (lang === 'en' ? en : tr), [lang])
  return { lang, setLang, tx }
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
