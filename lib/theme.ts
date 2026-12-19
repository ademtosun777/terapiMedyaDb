'use client'

import { useSyncExternalStore } from 'react'

/** Look of the app; Ember is the default. 'classic' = Bondlio; 'ember' = dark glass with an orange glow. Kept in this browser. */
export type Theme = 'classic' | 'ember'
const KEY = 'terapi-theme'
const EVENT = 'terapi-theme'

function read(): Theme {
  try { return localStorage.getItem(KEY) === 'classic' ? 'classic' : 'ember' } catch { return 'ember' }
}

export function useTheme() {
  const theme = useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); window.addEventListener('storage', cb); return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb) } },
    read,
    () => 'ember' as Theme,
  )
  function setTheme(t: Theme) {
    try { localStorage.setItem(KEY, t) } catch { /* private mode */ }
    document.documentElement.dataset.theme = t
    window.dispatchEvent(new Event(EVENT))
  }
  return { theme, setTheme }
}

/** Runs before the first paint so the chosen theme never flashes. */
export const THEME_SCRIPT = `try{if(localStorage.getItem('${KEY}')==='classic'||location.pathname.startsWith('/rapor'))document.documentElement.dataset.theme='classic'}catch(e){}`
