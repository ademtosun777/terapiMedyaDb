import type { Metadata } from 'next'
import { Nunito, Manrope } from 'next/font/google'
import { DocumentLanguage } from '@/lib/i18n'
import { THEME_SCRIPT } from '@/lib/theme'
import './globals.css'

// Same font as Bondlio.
const nunito = Nunito({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600', '700'] })
// Font of the Ember theme (picked in globals.css).
const manrope = Manrope({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600', '700', '800'], variable: '--font-manrope' })

export const metadata: Metadata = {
  // The tab title comes from each page (components/PageTitle.tsx).
  description: 'Terapi Medya yönetim bilgi sistemi',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" data-theme="ember" className={`${nunito.className} ${manrope.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body className="min-h-screen"><DocumentLanguage />{children}</body>
    </html>
  )
}
