'use client'

import { useEffect, useState } from 'react'
import { Button, Modal, Notice, field } from '@/components/ui'
import { SubscriptionForm } from '@/components/SubscriptionForm'
import { useLang } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'

type Account = { id: string; full_name: string | null; email: string | null; role: string; team_member_id: number | null }
type Assignment = {
  id: number; company_id: number; responsible_id: number | null
  services: { name: string }
}

export function AdSpecialistAssignments({ period, onClose, onSaved }: {
  period: string; onClose: () => void; onSaved: (message: string) => void
}) {
  const { tx } = useLang()
  const [data, setData] = useState<{
    accounts: Account[]; members: { id: number; full_name: string }[]
    companies: { id: number; name: string }[]; subscriptions: Assignment[]
  } | null>(null)
  const [company, setCompany] = useState('')
  const [subscription, setSubscription] = useState('')
  const [user, setUser] = useState('')
  const [member, setMember] = useState('')
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const supabase = createClient()
    let live = true
    Promise.all([
      supabase.from('profiles').select('id, full_name, email, role, team_member_id').in('role', ['user', 'reklamci']).order('full_name'),
      supabase.from('team_members').select('id, full_name').eq('active', true).order('full_name'),
      supabase.from('companies').select('id, name').eq('active', true).order('name'),
      supabase.from('subscriptions').select('id, company_id, responsible_id, services!inner(name, kind)').eq('services.kind', 'ads').eq('status', 'active').order('id'),
    ]).then(([accounts, members, companies, subscriptions]) => {
      if (!live) return
      const failure = accounts.error ?? members.error ?? companies.error ?? subscriptions.error
      if (failure) { setError(failure.message); return }
      setData({ accounts: accounts.data ?? [], members: members.data ?? [], companies: companies.data ?? [], subscriptions: subscriptions.data as unknown as Assignment[] ?? [] })
    })
    return () => { live = false }
  }, [])

  const account = data?.accounts.find(row => row.id === user)
  const assignment = data?.subscriptions.find(row => row.id === Number(subscription))
  const currentMember = data?.members.find(row => row.id === assignment?.responsible_id)
  const teamMember = account?.team_member_id ? String(account.team_member_id) : member
  const canSave = !!assignment && !!account && !!teamMember && !busy

  if (creating && company) return <SubscriptionForm companyId={Number(company)} adsOnly
    defaultStart={period} onClose={() => setCreating(false)} onSaved={onSaved} />

  return <Modal title={tx('Reklam Yöneticisi Ata', 'Assign Ad Manager')} onClose={() => { if (!busy) onClose() }}
    footer={<>
      <Button variant="ghost" disabled={busy} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
      <Button disabled={!canSave} onClick={async () => {
        if (!canSave) return
        setBusy(true)
        setError('')
        const result = await createClient().rpc('assign_ad_specialist', {
          p_subscription: Number(subscription), p_user: user, p_team_member: Number(teamMember),
        })
        setBusy(false)
        if (result.error) { setError(result.error.message); return }
        onSaved(tx('Reklam yöneticisi yetkisi ve klinik ataması kaydedildi.', 'Ad manager access and clinic assignment saved.'))
      }}>{tx('Yetki Ver ve Ata', 'Grant Access and Assign')}</Button>
    </>}>
    {error && <Notice tone="red">{error}</Notice>}
    <label className="grid gap-1 text-sm">{tx('Klinik', 'Clinic')}
      <select className={field} value={company} disabled={busy || !data} onChange={event => { setCompany(event.target.value); setSubscription('') }}>
        <option value="">{tx('Klinik seçin', 'Choose a clinic')}</option>
        {data?.companies.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
    </label>
    {company && <>
      <label className="grid gap-1 text-sm">{tx('Reklam aboneliği', 'Ad subscription')}
        <select className={field} value={subscription} disabled={busy} onChange={event => setSubscription(event.target.value)}>
          <option value="">{tx('Hizmet seçin', 'Choose a service')}</option>
          {data?.subscriptions.filter(row => row.company_id === Number(company)).map(row =>
            <option key={row.id} value={row.id}>{row.services.name} · #{row.id}</option>)}
        </select>
      </label>
      {assignment && <p className="text-xs text-muted">{tx('Mevcut sorumlu', 'Current specialist')} · {currentMember?.full_name ?? '—'}</p>}
      <Button variant="ghost" disabled={busy} onClick={() => setCreating(true)}>{tx('Reklam Aboneliği Ekle', 'Add Ad Subscription')}</Button>
    </>}
    <label className="grid gap-1 text-sm">{tx('Yetki verilecek kullanıcı', 'User to grant access to')}
      <select className={field} value={user} disabled={busy || !data} onChange={event => { setUser(event.target.value); setMember('') }}>
        <option value="">{tx('Kullanıcı seçin', 'Choose a user')}</option>
        {data?.accounts.map(row => <option key={row.id} value={row.id}>{row.full_name ? `${row.full_name} · ${row.email ?? ''}` : row.email}</option>)}
      </select>
    </label>
    {account && <label className="grid gap-1 text-sm">{tx('Terapi Team üyesi', 'Terapi Team member')}
      <select className={field} value={teamMember} disabled={busy || !!account.team_member_id} onChange={event => setMember(event.target.value)}>
        <option value="">{tx('Ekip üyesi seçin', 'Choose a team member')}</option>
        {data?.members.map(row => <option key={row.id} value={row.id}>{row.full_name}</option>)}
      </select>
    </label>}
  </Modal>
}
