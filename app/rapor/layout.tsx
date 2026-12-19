'use client'

import { useLayoutEffect } from 'react'

/** Reports (Bakiye Kartı, maaş bordrosu) are printable documents: always the light, classic look. */
export default function ReportLayout({ children }: { children: React.ReactNode }) {
  useLayoutEffect(() => {
    const html = document.documentElement
    const before = html.dataset.theme
    html.dataset.theme = 'classic'
    return () => { if (before) html.dataset.theme = before }
  }, [])
  return children
}
