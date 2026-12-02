'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const { error } = await createClient().auth.signInWithPassword({ email, password })
    if (error) {
      setError('E-posta veya şifre hatalı.')
      setLoading(false)
      return
    }
    router.push('/')
    router.refresh()
  }

  const input = 'w-full px-4 py-2.5 rounded-xl text-sm outline-none bg-bg text-ink border-[1.5px] border-line focus:border-brand'

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-bg">
      <div className="bg-white rounded-2xl shadow-sm w-full max-w-md p-8 border border-line">
        <div className="flex justify-center mb-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/terapi-logo-login.png" alt="Terapi Medya — creative agency, we love details" width={277} height={200} className="h-40 w-auto py-2" />
        </div>
        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-semibold mb-1.5">E-posta</span>
            <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
              placeholder="ornek@terapimedya.com" className={input} />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold mb-1.5">Şifre</span>
            <input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}
              placeholder="••••••••" className={input} />
          </label>
          {error && (
            <div className="px-4 py-3 rounded-xl text-sm" style={{ background: '#FEF2F2', color: '#EF4444', border: '1px solid #FECACA' }}>{error}</div>
          )}
          <button type="submit" disabled={loading}
            className="w-full py-2.5 rounded-xl text-sm font-bold text-white bg-brand hover:opacity-90 transition-opacity disabled:opacity-50">
            {loading ? 'Giriş yapılıyor...' : 'Giriş Yap'}
          </button>
        </form>
      </div>
    </div>
  )
}
