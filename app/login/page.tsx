'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { PageTitle } from '@/components/PageTitle'
import { createClient } from '@/lib/supabase/client'
import { useLang } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const { lang, setLang, tx } = useLang()
  const { theme } = useTheme()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const { error } = await createClient().auth.signInWithPassword({ email, password })
    if (error) {
      setError(tx('E-posta veya şifre hatalı.', 'Wrong e-mail or password.'))
      setLoading(false)
      return
    }
    const request = new URLSearchParams(window.location.search).get('authorization_id')
    router.push(request ? `/oauth/consent?authorization_id=${encodeURIComponent(request)}` : '/')
    router.refresh()
  }

  const input = 'w-full px-4 py-2.5 rounded-xl text-sm outline-none bg-bg text-ink border-[1.5px] border-line focus:border-brand'

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-bg">
      <PageTitle>{tx('Giriş', 'Sign in')}</PageTitle>
      <div className="bg-white rounded-2xl shadow-sm w-full max-w-md p-8 border border-line relative">
        <div className="absolute top-4 right-4 flex items-center gap-1 p-1 rounded-lg bg-bg border border-line">
          {(['tr', 'en'] as const).map(l => (
            <button key={l} type="button" onClick={() => setLang(l)} className="px-2 py-0.5 rounded-md text-[11px] font-semibold"
              style={{ background: lang === l ? 'var(--brand)' : 'transparent', color: lang === l ? 'var(--on-brand)' : 'var(--muted)' }}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        {/* The light file has white lettering, for the dark theme. */}
        <div className="flex justify-center mt-2 mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={theme === 'ember' ? '/terapi-logo-login-light.png' : '/terapi-logo-login.png'} width={157} height={200} alt="Terapi Medya — creative agency, we love details" />
        </div>
        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-semibold mb-1.5">{tx('E-posta', 'E-mail')}</span>
            <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
              placeholder="ornek@terapimedya.com" className={input} />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold mb-1.5">{tx('Şifre', 'Password')}</span>
            <input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}
              placeholder="••••••••" className={input} />
          </label>
          {error && (
            <div className="px-4 py-3 rounded-xl text-sm" style={{ background: 'color-mix(in srgb, #FEF2F2 var(--tm), transparent)', color: 'var(--c-red)', border: '1px solid #FECACA' }}>{error}</div>
          )}
          <button type="submit" disabled={loading}
            className="w-full py-2.5 rounded-xl text-sm font-bold text-white bg-brand hover:opacity-90 transition-opacity disabled:opacity-50">
            {loading ? tx('Giriş yapılıyor...', 'Signing in...') : tx('Giriş Yap', 'Sign in')}
          </button>
        </form>
      </div>
    </div>
  )
}
