import type { Metadata } from 'next'
import { Nunito } from 'next/font/google'
import './globals.css'

// Same font as Bondlio.
const nunito = Nunito({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600', '700'] })

export const metadata: Metadata = {
  title: 'Terapi Medya',
  description: 'Terapi Medya yönetim sistemi',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" className={nunito.className}>
      <body className="min-h-screen">{children}</body>
    </html>
  )
}
