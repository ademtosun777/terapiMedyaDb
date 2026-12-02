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

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-line w-full max-w-sm p-8 shadow-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 w-12 h-12 rounded-xl bg-brand text-white flex items-center justify-center text-lg font-bold">T</div>
          <h1 className="text-lg font-semibold">Terapi Medya</h1>
          <p className="text-sm text-muted">Yönetim sistemine giriş</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-semibold mb-1.5">E-posta</span>
            <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-line bg-bg text-sm outline-none focus:border-brand" />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold mb-1.5">Şifre</span>
            <input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-line bg-bg text-sm outline-none focus:border-brand" />
          </label>
          {error && <p className="px-3.5 py-2.5 rounded-lg text-sm bg-red-50 text-red-600 border border-red-200">{error}</p>}
          <button type="submit" disabled={loading}
            className="w-full py-2.5 rounded-lg text-sm font-semibold text-white bg-brand hover:opacity-90 disabled:opacity-50">
            {loading ? 'Giriş yapılıyor…' : 'Giriş yap'}
          </button>
        </form>
      </div>
    </div>
  )
}
