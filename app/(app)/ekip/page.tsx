'use client'

import { useEffect, useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { TINT } from '@/lib/format'
import { useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, THead, field, th } from '@/components/ui'
import { DEFAULT_PAGE_SIZE, Pager } from '@/components/Pager'
import { DateInput } from '@/components/DateInput'
import { SortTh, sortRows, useSort } from '@/components/SortTh'

type Member = {
  id: number
  full_name: string
  firm: string | null
  phone: string | null
  email: string | null
  address: string | null
  department_id: number | null
  start_date: string | null
  end_date: string | null
  active: boolean
  notes: string | null
}
type Department = { id: number; name: string }
const textFields = [
  ['full_name', 'Ad soyad', 'Full name', 'text'], ['firm', 'Firma', 'Company', 'text'],
  ['phone', 'Telefon', 'Phone', 'tel'], ['email', 'E-posta', 'Email', 'email'],
  ['start_date', 'Başlangıç tarihi', 'Start date', 'date'], ['end_date', 'Bitiş tarihi', 'End date', 'date'],
] as const
const emptyMember: Member = {
  id: 0, full_name: '', firm: null, phone: null, email: null, address: null,
  department_id: null, start_date: null, end_date: null, active: true, notes: null,
}
const columns = 'id,full_name,firm,phone,email,address,department_id,start_date,end_date,active,notes'

export default function TeamPage() {
  const { me } = useMe()
  const { lang, tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [members, setMembers] = useState<Member[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Member | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('active')
  const [page, setPage] = useState(0)
  const { sort, toggle } = useSort<'id' | 'full_name' | 'department' | 'start_date' | 'active'>({ key: 'id', dir: 'desc' })
  const sortBy: typeof toggle = (key, direction) => {
    toggle(key, direction)
    setPage(0)
  }
  const admin = me?.role === 'admin'

  useEffect(() => {
    if (!admin) return
    let live = true
    Promise.all([
      supabase.from('team_members').select(columns).order('id'),
      supabase.from('lookups').select('id,name').eq('type', 'department').order('name'),
    ]).then(([team, depts]) => {
      if (!live) return
      setError(team.error?.message ?? depts.error?.message ?? '')
      setMembers(team.data ?? [])
      setDepartments(depts.data ?? [])
      setLoading(false)
    })
    return () => { live = false }
  }, [admin, supabase])

  if (!admin) return null
  const dept = new Map(departments.map(d => [d.id, d.name]))
  const department = (m: Member) => dept.get(m.department_id ?? 0) ?? ''
  const search = query.trim().toLocaleLowerCase(lang)
  const filtered = members.filter(m =>
    (!status || (status === 'active') === m.active) &&
    (!search || [m.full_name, m.firm, m.phone, m.email, department(m)]
      .some(value => value?.toLocaleLowerCase(lang).includes(search))))
  const sorted = sortRows(filtered, sort, (m, key) =>
    key === 'department' ? department(m) : key === 'active' ? Number(m.active) : m[key])

  return <>
    <PageHeader title="Terapi Team">
      <Button onClick={() => setEditing(emptyMember)}>{tx('Üye ekle', 'Add member')}</Button>
    </PageHeader>
    {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}
    <div className="flex flex-wrap gap-2 mb-3">
      <input className={field} value={query} onChange={e => { setQuery(e.target.value); setPage(0) }}
        aria-label={tx('Ekipte ara', 'Search team')} placeholder={tx('Ekipte ara', 'Search team')} />
      <select className={field} value={status} onChange={e => { setStatus(e.target.value); setPage(0) }} aria-label={tx('Durum', 'Status')}>
        <option value="">{tx('Tümü', 'All')}</option><option value="active">{tx('Aktif', 'Active')}</option>
        <option value="inactive">{tx('Pasif', 'Inactive')}</option>
      </select>
    </div>
    <Card className="overflow-x-auto">
      {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : sorted.length === 0 ? <Empty>{tx('Ekip üyesi bulunamadı.', 'No team members found.')}</Empty> :
        <table className="w-full text-sm min-w-[600px]">
          <THead tint={TINT.team}>
            <SortTh k="id" sort={sort} onSort={sortBy}>ID</SortTh>
            <SortTh k="full_name" sort={sort} onSort={sortBy} firstDir="asc">{tx('Ad soyad', 'Full name')}</SortTh>
            <SortTh k="department" sort={sort} onSort={sortBy} firstDir="asc">{tx('Departman', 'Department')}</SortTh>
            <SortTh k="start_date" sort={sort} onSort={sortBy}>{tx('Başlangıç', 'Start date')}</SortTh>
            <SortTh k="active" sort={sort} onSort={sortBy}>{tx('Durum', 'Status')}</SortTh>
            <th className={th} />
          </THead>
          <tbody>{sorted.slice(page * DEFAULT_PAGE_SIZE, (page + 1) * DEFAULT_PAGE_SIZE).map(m => (
            <tr key={m.id} className="border-t border-hairline hover:bg-bg">
              <td className="px-3 py-2 tabular">{m.id}</td>
              <td className="px-3 py-2"><div className="font-semibold">{m.full_name}</div><div className="text-xs text-muted">{m.firm}</div></td>
              <td className="px-3 py-2">{department(m) || '—'}</td>
              <td className="px-3 py-2">{m.start_date ? fmtDate(m.start_date, lang) : '—'}</td>
              <td className="px-3 py-2"><Badge tone={m.active ? 'green' : 'gray'}>{m.active ? tx('Aktif', 'Active') : tx('Pasif', 'Inactive')}</Badge></td>
              <td className="px-3 py-2 text-right"><button type="button" className="p-1.5 rounded-lg text-muted hover:bg-brand-soft hover:text-brand"
                onClick={() => setEditing(m)} aria-label={tx('Düzenle', 'Edit') + ' ' + m.full_name}><Pencil size={15} /></button></td>
            </tr>
          ))}</tbody>
        </table>}
      <Pager page={page} size={DEFAULT_PAGE_SIZE} total={sorted.length} onPage={setPage} />
    </Card>
    {editing && <MemberForm member={editing} departments={departments} onClose={() => setEditing(null)} onSaved={member => {
      setMembers(rows => rows.some(row => row.id === member.id) ? rows.map(row => row.id === member.id ? member : row) : [...rows, member])
      setPage(0)
      setEditing(null)
    }} />}
  </>
}

function MemberForm({ member, departments, onClose, onSaved }: {
  member: Member; departments: Department[]; onClose: () => void; onSaved: (member: Member) => void
}) {
  const { tx } = useLang()
  const [form, setForm] = useState(member)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const change = <K extends keyof Member>(key: K, value: Member[K]) => setForm(current => ({ ...current, [key]: value }))

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !form.full_name.trim()) return
    setSaving(true)
    setError('')
    const { id, ...values } = form
    values.full_name = values.full_name.trim()
    const table = createClient().from('team_members')
    const mutation = id ? table.update(values).eq('id', id) : table.insert(values)
    const { data, error } = await mutation.select(columns).single()
    if (error) {
      setError(error.message)
      setSaving(false)
    } else onSaved(data)
  }

  return <Modal title={member.id ? tx('Ekip üyesini düzenle', 'Edit team member') : tx('Ekip üyesi ekle', 'Add team member')}
    onClose={() => { if (!saving) onClose() }}
    footer={<Button type="submit" form="team-member-form" disabled={saving}>{tx('Kaydet', 'Save')}</Button>}>
    <form id="team-member-form" onSubmit={save} className="grid sm:grid-cols-2 gap-3">
      {textFields.map(([key, tr, en, type]) => (
        <label key={key} className="grid gap-1 text-sm">{tx(tr, en)}
          {type === 'date'
            ? <DateInput className={field} value={form[key] ?? ''} onChange={e => change(key, e.target.value || null)} />
            : <input className={field} type={type} required={key === 'full_name'} value={form[key] ?? ''}
              onChange={e => change(key, key === 'full_name' ? e.target.value : e.target.value || null)} />}
        </label>
      ))}
      <label className="grid gap-1 text-sm">{tx('Departman', 'Department')}
        <select className={field} value={form.department_id ?? ''} onChange={e => change('department_id', Number(e.target.value) || null)}>
          <option value="">—</option>{departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">{tx('Durum', 'Status')}
        <select className={field} value={String(form.active)} onChange={e => change('active', e.target.value === 'true')}>
          <option value="true">{tx('Aktif', 'Active')}</option><option value="false">{tx('Pasif', 'Inactive')}</option>
        </select>
      </label>
      {([['address', 'Adres', 'Address'], ['notes', 'Notlar', 'Notes']] as const).map(([key, tr, en]) => (
        <label key={key} className="sm:col-span-2 grid gap-1 text-sm">{tx(tr, en)}
          <textarea className={field} value={form[key] ?? ''} onChange={e => change(key, e.target.value || null)} />
        </label>
      ))}
      {error && <div className="sm:col-span-2"><Notice tone="red">{error}</Notice></div>}
    </form>
  </Modal>
}
