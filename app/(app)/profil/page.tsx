'use client'

import { useState } from 'react'
import { UserRound, KeyRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useMe } from '@/lib/me'
import { ROLE_COLOR, ROLE_LABEL } from '@/lib/format'
import { Button, Card, Notice, PageHeader, field } from '@/components/ui'

export default function ProfilePage() {
  const { me } = useMe()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)

  async function changePassword() {
    if (pw.length < 8) return setMsg({ tone: 'red', text: 'Şifre en az 8 karakter olmalı.' })
    if (pw !== pw2) return setMsg({ tone: 'red', text: 'Şifreler aynı değil.' })
    setSaving(true)
    const { error } = await createClient().auth.updateUser({ password: pw })
    setSaving(false)
    if (error) return setMsg({ tone: 'red', text: error.message })
    setPw(''); setPw2('')
    setMsg({ tone: 'green', text: 'Şifreniz değiştirildi.' })
  }

  const rows: [string, React.ReactNode][] = [
    ['Ad soyad', me?.fullName],
    ['E-posta', me?.email],
    ['Rol', me?.role && <span style={{ color: ROLE_COLOR[me.role] }}>{ROLE_LABEL[me.role]}</span>],
  ]

  return (
    <div className="space-y-4 max-w-xl">
      <PageHeader title="Profilim" />

      <Card title="Hesap bilgileri" icon={<UserRound size={16} color="#E8673A" />}>
        <div className="divide-y divide-line">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="text-muted">{label}</span>
              <span className="font-semibold text-right">{value || '—'}</span>
            </div>
          ))}
        </div>
        <p className="px-4 pb-3 text-[11px] text-muted">Ad ve rol değişikliği için bir admin ile görüşün.</p>
      </Card>

      <Card title="Şifre değiştir" icon={<KeyRound size={16} color="#E8673A" />}>
        <div className="p-4 space-y-3">
          <label className="block text-xs font-semibold">Yeni şifre
            <input type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} className={`${field} w-full mt-1`} />
          </label>
          <label className="block text-xs font-semibold">Yeni şifre (tekrar)
            <input type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} className={`${field} w-full mt-1`} />
          </label>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <Button onClick={changePassword} disabled={saving || !pw}>{saving ? '…' : 'Şifreyi değiştir'}</Button>
        </div>
      </Card>
    </div>
  )
}
