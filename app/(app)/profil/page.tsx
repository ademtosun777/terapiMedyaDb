'use client'

import { useState } from 'react'
import { UserRound, KeyRound, Languages } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { useLang } from '@/lib/i18n'
import { ROLE_COLOR, roleLabel } from '@/lib/format'
import { ClaudeConnectCard } from '@/components/ClaudeConnectCard'
import { Button, Card, Notice, PageHeader, field } from '@/components/ui'

export default function ProfilePage() {
  const { me } = useMe()
  const { lang, setLang, tx } = useLang()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)

  async function changePassword() {
    if (pw.length < 8) return setMsg({ tone: 'red', text: tx('Şifre en az 8 karakter olmalı.', 'Password must be at least 8 characters.') })
    if (pw !== pw2) return setMsg({ tone: 'red', text: tx('Şifreler aynı değil.', 'Passwords do not match.') })
    setSaving(true)
    const { error } = await createClient().auth.updateUser({ password: pw })
    setSaving(false)
    if (error) return setMsg({ tone: 'red', text: error.message })
    setPw(''); setPw2('')
    setMsg({ tone: 'green', text: tx('Şifreniz değiştirildi.', 'Your password has been changed.') })
  }

  const rows: [string, React.ReactNode][] = [
    [tx('Ad soyad', 'Full name'), me?.fullName],
    [tx('E-posta', 'E-mail'), me?.email],
    [tx('Rol', 'Role'), me?.role && <span style={{ color: ROLE_COLOR[me.role] }}>{roleLabel(me.role, lang)}</span>],
  ]

  return (
    <div className="space-y-4 max-w-xl">
      <PageHeader title={tx('Profilim', 'My profile')} subtitle={tx('Adın, dil tercihin ve şifren.', 'Your name, language and password.')} />

      <Card title={tx('Hesap bilgileri', 'Account details')} icon={<UserRound size={16} color="var(--brand)" />}>
        <div className="divide-y divide-line">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="text-muted">{label}</span>
              <span className="font-semibold text-right">{value || '—'}</span>
            </div>
          ))}
        </div>
        <p className="px-4 pb-3 text-[11px] text-muted">{tx('Ad ve rol değişikliği için bir admin ile görüşün.', 'Ask an admin to change your name or role.')}</p>
      </Card>

      <Card title={tx('Dil', 'Language')} icon={<Languages size={16} color="var(--brand)" />}>
        <div className="p-4 flex gap-2">
          {(['tr', 'en'] as const).map(l => (
            <button key={l} onClick={() => setLang(l)} className="px-4 py-2 rounded-xl text-sm font-semibold"
              style={lang === l ? { background: 'var(--brand)', color: 'var(--on-brand)' } : { border: '1px solid #ede9e3', color: 'color-mix(in srgb, #4A4A4A var(--im), #fff)' }}>
              {l === 'tr' ? 'Türkçe' : 'English'}
            </button>
          ))}
        </div>
      </Card>

      <Card title={tx('Şifre değiştir', 'Change password')} icon={<KeyRound size={16} color="var(--brand)" />}>
        <div className="p-4 space-y-3">
          <label className="block text-xs font-semibold">{tx('Yeni şifre', 'New password')}
            <input type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} className={`${field} w-full mt-1`} />
          </label>
          <label className="block text-xs font-semibold">{tx('Yeni şifre (tekrar)', 'New password (again)')}
            <input type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} className={`${field} w-full mt-1`} />
          </label>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <Button onClick={changePassword} disabled={saving || !pw}>{saving ? '…' : tx('Şifreyi değiştir', 'Change password')}</Button>
        </div>
      </Card>

      {canFinance(me?.role) && <ClaudeConnectCard />}
    </div>
  )
}
