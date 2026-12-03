'use client'

import { PagedRows } from '@/components/Pager'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useState } from 'react'
import { Plus, UserPlus, KeyRound, Ban, CheckCircle2, Copy } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useMe } from '@/lib/me'
import { ROLE_KEYS, TINT, roleLabel } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, field } from '@/components/ui'

type Profile = { id: string; email: string | null; full_name: string | null; role: string; team_member_id: number | null; created_at: string }
type Member = { id: number; full_name: string; active: boolean }
type AuthInfo = { id: string; last_sign_in_at: string | null; blocked: boolean }

/** 12 characters, no look-alikes (0/O, 1/l). */
function newPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(bytes, b => chars[b % chars.length]).join('')
}

async function api(method: string, body?: unknown) {
  const res = await fetch('/api/users', { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

export default function UsersPage() {
  const { sort: userSort, toggle: userToggle } = useSort<'name' | 'role' | 'member' | 'signIn'>({ key: 'name', dir: 'asc' })
  const { me } = useMe()
  const { lang, tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [auth, setAuth] = useState<Record<string, AuthInfo>>({})
  const [keyMissing, setKeyMissing] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [savedId, setSavedId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [pwFor, setPwFor] = useState<Profile | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    supabase.from('profiles').select('id, email, full_name, role, team_member_id, created_at').order('created_at')
      .then(({ data, error }) => error ? setError(error.message) : setProfiles(data as Profile[]))
    supabase.from('team_members').select('id, full_name, active').order('full_name')
      .then(({ data }) => setMembers((data as Member[]) ?? []))
    api('GET').then(r => {
      if (r.status === 501) setKeyMissing(true)
      else if (r.ok) setAuth(Object.fromEntries((r.data as AuthInfo[]).map(a => [a.id, a])))
    })
  }, [supabase, reload])

  async function update(p: Profile, patch: Partial<Profile>) {
    setError('')
    const { error } = await supabase.from('profiles').update(patch).eq('id', p.id)
    if (error) { setError(error.message); return }
    setProfiles(list => list.map(x => (x.id === p.id ? { ...x, ...patch } : x)))
    setSavedId(p.id)
    setTimeout(() => setSavedId(id => (id === p.id ? null : id)), 1500)
  }

  async function setBlocked(p: Profile, blocked: boolean) {
    setError(''); setMessage('')
    const r = await api('PATCH', { id: p.id, blocked })
    if (!r.ok) return setError(r.data.error ?? r.status)
    setMessage(blocked ? tx(`${p.full_name || p.email} artık giriş yapamaz.`, `${p.full_name || p.email} can no longer sign in.`)
      : tx(`${p.full_name || p.email} yeniden giriş yapabilir.`, `${p.full_name || p.email} can sign in again.`))
    setReload(x => x + 1)
  }

  const select = 'bg-white border border-line rounded-xl px-2 py-1.5 text-sm'

  return (
    <>
      <PageHeader title={tx('Kullanıcılar', 'Users')}
        subtitle={tx('Giriş hesapları, roller ve reklamcıların hangi ekip üyesi olduğu.', 'Logins, roles and which team member each ads specialist is.')}>
        <Button onClick={() => { setMessage(''); setAdding(true) }} disabled={keyMissing}>
          <span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Kullanıcı ekle', 'Add user')}</span></Button>
      </PageHeader>

      {keyMissing && (
        <div className="mb-4"><Notice>
          {tx('Uygulamadan kullanıcı eklemek için Supabase gizli anahtarı (secret key) tanımlı olmalı: ',
            'To add users from the app, the Supabase secret key must be set: ')}
          <b>SUPABASE_SECRET_KEY</b>{' '}
          {tx('(.env.local ve Vercel → Settings → Environment Variables). O zamana kadar hesaplar Supabase panelinden açılır: Authentication → Users → Add user.',
            '(.env.local and Vercel → Settings → Environment Variables). Until then, logins are created in Supabase: Authentication → Users → Add user.')}
        </Notice></div>
      )}
      {message && <div className="mb-4"><Notice tone="green">{message}</Notice></div>}
      {error && <div className="mb-4"><Notice tone="red">{error}</Notice></div>}

      <Card className="overflow-x-auto">
        {profiles.length === 0 ? <Empty>{tx('Henüz kullanıcı yok.', 'No users yet.')}</Empty> : (
          <table className="w-full text-sm min-w-[760px]">
            <thead className="text-xs text-left text-ink" style={{ background: TINT.users }}>
              <tr>
                <SortTh k="name" sort={userSort} onSort={userToggle} firstDir="asc">{tx('Kullanıcı', 'User')}</SortTh>
                <SortTh k="role" sort={userSort} onSort={userToggle} firstDir="asc">{tx('Rol', 'Role')}</SortTh>
                <SortTh k="member" sort={userSort} onSort={userToggle} firstDir="asc">{tx('Ekip üyesi', 'Team member')}</SortTh>
                <SortTh k="signIn" sort={userSort} onSort={userToggle}>{tx('Son giriş', 'Last sign-in')}</SortTh>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <PagedRows columns={5} rows={sortRows(profiles, userSort, (p, key) => ({
                name: p.full_name || p.email,
                role: roleLabel(p.role, lang),
                member: members.find(m => m.id === p.team_member_id)?.full_name,
                signIn: auth[p.id]?.last_sign_in_at,
              })[key])} render={p => {
                const a = auth[p.id]
                const self = p.id === me?.id
                return (
                  <tr key={p.id} className={`border-t border-hairline ${a?.blocked ? 'opacity-60' : ''}`}>
                    <td className="px-4 py-2">
                      <input defaultValue={p.full_name ?? ''} aria-label={tx('Ad soyad', 'Full name')}
                        onBlur={e => e.target.value !== (p.full_name ?? '') && update(p, { full_name: e.target.value })}
                        className="font-medium px-2 py-1 -ml-2 rounded-lg border border-transparent hover:border-line focus:border-brand outline-none" />
                      <p className="text-xs text-muted">{p.email} {a?.blocked && <Badge tone="red">{tx('erişim kapalı', 'blocked')}</Badge>}</p>
                    </td>
                    <td className="px-3 py-2">
                      <select value={p.role} disabled={self} aria-label={tx('Rol', 'Role')}
                        title={self ? tx('Kendi rolünüzü değiştiremezsiniz', 'You cannot change your own role') : undefined}
                        onChange={e => update(p, { role: e.target.value })} className={select}>
                        {ROLE_KEYS.map(v => <option key={v} value={v}>{roleLabel(v, lang)}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select value={p.team_member_id ?? ''} aria-label={tx('Ekip üyesi', 'Team member')}
                        onChange={e => update(p, { team_member_id: e.target.value ? Number(e.target.value) : null })} className={`${select} max-w-56`}>
                        <option value="">—</option>
                        {members.map(m => <option key={m.id} value={m.id}>{m.full_name}{m.active ? '' : tx(' (pasif)', ' (inactive)')}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2 text-xs text-muted whitespace-nowrap">
                      {a ? (a.last_sign_in_at ? fmtDate(a.last_sign_in_at, lang) : tx('hiç girmedi', 'never')) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {savedId === p.id && <span className="text-xs text-emerald-700 mr-2">{tx('Kaydedildi', 'Saved')}</span>}
                      {!keyMissing && (
                        <>
                          <button onClick={() => { setMessage(''); setPwFor(p) }} title={tx('Şifre belirle', 'Set password')}
                            className="p-1.5 rounded-lg text-muted hover:text-brand hover:bg-brand-soft"><KeyRound size={15} /></button>
                          {!self && (a?.blocked
                            ? <button onClick={() => setBlocked(p, false)} title={tx('Erişimi aç', 'Unblock')} className="p-1.5 rounded-lg text-green-600 hover:bg-green-50"><CheckCircle2 size={15} /></button>
                            : <button onClick={() => setBlocked(p, true)} title={tx('Erişimi kapat', 'Block sign-in')} className="p-1.5 rounded-lg text-muted hover:text-red-500 hover:bg-red-50"><Ban size={15} /></button>)}
                        </>
                      )}
                    </td>
                  </tr>
                )
              }} />
          </table>
        )}
      </Card>
      <p className="text-xs text-muted mt-3">
        {tx('Reklamcıyı kendi ekip üyesine bağlayın ki Reklamcı Paneli’nde kendi müşterilerini görsün. Ayrılan biri için “Erişimi kapat” kullanın; kayıtları silinmez.',
          'Link each ads specialist to their team member so they see their own customers in the Ad Spend Panel. Use “Block sign-in” for someone who leaves; their records stay.')}
      </p>

      {adding && <AddUser members={members} onClose={() => setAdding(false)}
        onSaved={text => { setAdding(false); setMessage(text); setReload(x => x + 1) }} />}
      {pwFor && <SetPassword profile={pwFor} onClose={() => setPwFor(null)}
        onSaved={text => { setPwFor(null); setMessage(text) }} />}
    </>
  )
}

function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { tx } = useLang()
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex gap-1 mt-1">
      <input value={value} onChange={e => onChange(e.target.value)} className={`${field} flex-1 min-w-0 font-mono`} autoComplete="off" />
      <button type="button" onClick={() => onChange(newPassword())} className="px-3 rounded-xl text-xs font-semibold border border-line hover:bg-bg">{tx('Oluştur', 'Generate')}</button>
      <button type="button" onClick={() => { navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1200) }}
        title={tx('Kopyala', 'Copy')} className="px-2.5 rounded-xl border border-line hover:bg-bg">{copied ? '✓' : <Copy size={14} />}</button>
    </div>
  )
}

function AddUser({ members, onClose, onSaved }: { members: Member[]; onClose: () => void; onSaved: (t: string) => void }) {
  const { lang, tx } = useLang()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('user')
  const [member, setMember] = useState<number | null>(null)
  const [password, setPassword] = useState(newPassword)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    if (!name.trim() || !email.trim()) return setError(tx('Ad ve e-posta gerekli.', 'Name and e-mail are required.'))
    if (password.length < 8) return setError(tx('Şifre en az 8 karakter olmalı.', 'Password must be at least 8 characters.'))
    setSaving(true); setError('')
    const r = await api('POST', { email, password, full_name: name.trim(), role, team_member_id: member })
    setSaving(false)
    if (!r.ok) return setError(r.data.error ?? String(r.status))
    onSaved(tx(`${name} eklendi. Giriş bilgilerini kendisine iletin: ${email} — şifreyi ilk girişte Profilim’den değiştirebilir.`,
      `${name} was added. Send them their sign-in: ${email} — they can change the password in My profile.`))
  }

  const label = 'text-xs font-semibold block'
  return (
    <Modal title={tx('Kullanıcı ekle', 'Add user')} icon={<UserPlus size={16} color="#E8673A" />} tint={TINT.users} onClose={onClose}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? tx('Ekleniyor…', 'Adding…') : tx('Ekle', 'Add')}</Button>
      </div>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className={label}>{tx('Ad soyad', 'Full name')} *
          <input value={name} onChange={e => setName(e.target.value)} className={`${field} w-full mt-1`} autoFocus />
        </label>
        <label className={label}>{tx('E-posta', 'E-mail')} *
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} className={`${field} w-full mt-1`} />
        </label>
        <label className={label}>{tx('Rol', 'Role')}
          <select value={role} onChange={e => setRole(e.target.value)} className={`${field} w-full mt-1`}>
            {ROLE_KEYS.map(v => <option key={v} value={v}>{roleLabel(v, lang)}</option>)}
          </select>
        </label>
        <label className={label}>{tx('Ekip üyesi', 'Team member')}
          <select value={member ?? ''} onChange={e => setMember(e.target.value ? Number(e.target.value) : null)} className={`${field} w-full mt-1`}>
            <option value="">—</option>
            {members.filter(m => m.active).map(m => <option key={m.id} value={m.id}>{m.full_name}</option>)}
          </select>
        </label>
      </div>
      <label className={label}>{tx('Başlangıç şifresi', 'Starting password')}
        <PasswordField value={password} onChange={setPassword} />
      </label>
      <p className="text-[11px] text-muted">{tx('Şifreyi kopyalayıp kişiye güvenli bir yoldan iletin. Kişi ilk girişten sonra Profilim’den değiştirebilir.',
        'Copy the password and send it to the person safely. They can change it in My profile after signing in.')}</p>
      {role === 'reklamci' && !member && <Notice>{tx('Reklamcıyı bir ekip üyesine bağlayın, yoksa müşterilerini göremez.', 'Link the ads specialist to a team member, or they will not see their customers.')}</Notice>}
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}

function SetPassword({ profile, onClose, onSaved }: { profile: Profile; onClose: () => void; onSaved: (t: string) => void }) {
  const { tx } = useLang()
  const [password, setPassword] = useState(newPassword)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setSaving(true); setError('')
    const r = await api('PATCH', { id: profile.id, password })
    setSaving(false)
    if (!r.ok) return setError(r.data.error ?? String(r.status))
    onSaved(tx(`${profile.full_name || profile.email} için yeni şifre kaydedildi. Kendisine iletin.`, `New password saved for ${profile.full_name || profile.email}. Send it to them.`))
  }
  return (
    <Modal title={`${tx('Şifre belirle', 'Set password')} · ${profile.full_name || profile.email}`} icon={<KeyRound size={16} color="#E8673A" />}
      tint={TINT.users} onClose={onClose}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving || password.length < 8}>{saving ? '…' : tx('Kaydet', 'Save')}</Button>
      </div>}>
      <p className="text-xs text-muted">{tx('Şifresini unutan biri için yeni şifre belirleyin. Eski şifre artık çalışmaz.', 'Set a new password for someone who forgot theirs. The old one stops working.')}</p>
      <PasswordField value={password} onChange={setPassword} />
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}
