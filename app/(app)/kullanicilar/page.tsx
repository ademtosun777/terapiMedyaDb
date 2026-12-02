'use client'

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useMe } from '@/lib/me'
import { ROLE_KEYS, TINT, roleLabel } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { Card, Empty, Notice, PageHeader } from '@/components/ui'

type Profile = { id: string; email: string | null; full_name: string | null; role: string; team_member_id: number | null; created_at: string }
type Member = { id: number; full_name: string; active: boolean }

export default function UsersPage() {
  const { me } = useMe()
  const { lang, tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [error, setError] = useState('')
  const [savedId, setSavedId] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('profiles').select('id, email, full_name, role, team_member_id, created_at').order('created_at')
      .then(({ data, error }) => error ? setError(error.message) : setProfiles(data as Profile[]))
    supabase.from('team_members').select('id, full_name, active').order('full_name')
      .then(({ data }) => setMembers((data as Member[]) ?? []))
  }, [supabase])

  async function update(p: Profile, patch: Partial<Profile>) {
    setError('')
    const { error } = await supabase.from('profiles').update(patch).eq('id', p.id)
    if (error) { setError(error.message); return }
    setProfiles(list => list.map(x => (x.id === p.id ? { ...x, ...patch } : x)))
    setSavedId(p.id)
    setTimeout(() => setSavedId(id => (id === p.id ? null : id)), 1500)
  }

  return (
    <>
      <PageHeader title={tx('Kullanıcılar', 'Users')} subtitle={tx('Rolleri ve reklamcıların hangi ekip üyesi olduğunu buradan belirleyin.', 'Set roles here, and which team member each ads specialist is.')} />
      <div className="mb-4">
        <Notice>
          {tx('Yeni giriş hesabı Supabase panelinden açılır:', 'New logins are created in the Supabase dashboard:')} <b>Authentication → Users → Add user</b>.{' '}
          {tx('Hesap açılınca burada “Kullanıcı” rolüyle görünür; doğru rolü buradan verin. Reklamcıyı kendi ekip üyesine bağlayın ki kendi müşterilerini görsün.',
            'A new login shows up here with the “User” role; give it the right role here. Link each ads specialist to their team member so they see their own customers.')}
        </Notice>
      </div>
      {error && <div className="mb-4"><Notice tone="red">{error}</Notice></div>}
      <Card className="overflow-x-auto">
        {profiles.length === 0 ? <Empty>{tx('Henüz kullanıcı yok.', 'No users yet.')}</Empty> : (
          <table className="w-full text-sm min-w-[640px]">
            <thead className="text-xs text-left text-ink" style={{ background: TINT.users }}>
              <tr>
                <th className="px-4 py-2.5 font-semibold">{tx('Kullanıcı', 'User')}</th>
                <th className="px-3 py-2.5 font-semibold">{tx('Rol', 'Role')}</th>
                <th className="px-3 py-2.5 font-semibold">{tx('Ekip üyesi', 'Team member')}</th>
                <th className="px-3 py-2.5 w-20" />
              </tr>
            </thead>
            <tbody>
              {profiles.map(p => (
                <tr key={p.id} className="border-t border-hairline">
                  <td className="px-4 py-2">
                    <input defaultValue={p.full_name ?? ''} aria-label={tx('Ad soyad', 'Full name')}
                      onBlur={e => e.target.value !== (p.full_name ?? '') && update(p, { full_name: e.target.value })}
                      className="font-medium px-2 py-1 -ml-2 rounded-lg border border-transparent hover:border-line focus:border-brand outline-none" />
                    <p className="text-xs text-muted">{p.email}</p>
                  </td>
                  <td className="px-3 py-2">
                    <select value={p.role} disabled={p.id === me?.id} aria-label={tx('Rol', 'Role')}
                      title={p.id === me?.id ? tx('Kendi rolünüzü değiştiremezsiniz', 'You cannot change your own role') : undefined}
                      onChange={e => update(p, { role: e.target.value })}
                      className="bg-white border border-line rounded-xl px-2 py-1.5 text-sm">
                      {ROLE_KEYS.map(v => <option key={v} value={v}>{roleLabel(v, lang)}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <select value={p.team_member_id ?? ''} aria-label={tx('Ekip üyesi', 'Team member')}
                      onChange={e => update(p, { team_member_id: e.target.value ? Number(e.target.value) : null })}
                      className="bg-white border border-line rounded-xl px-2 py-1.5 text-sm max-w-56">
                      <option value="">—</option>
                      {members.map(m => <option key={m.id} value={m.id}>{m.full_name}{m.active ? '' : tx(' (pasif)', ' (inactive)')}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2 text-xs text-emerald-700">{savedId === p.id ? tx('Kaydedildi', 'Saved') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  )
}
