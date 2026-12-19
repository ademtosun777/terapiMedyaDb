'use client'

import { useEffect, useMemo, useState } from 'react'
import { FilterSelect } from '@/components/FilterSelect'
import { DollarSign, Pencil, Plus, Search, Trash2, UserCheck, UsersRound, UserMinus } from 'lucide-react'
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
  payroll_enabled: boolean
  payroll_name: string | null
  payroll_alias_of: number | null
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
  department_id: null, start_date: null, end_date: null, active: true, payroll_enabled: true, payroll_name: null, payroll_alias_of: null, notes: null,
}
const columns = 'id,full_name,firm,phone,email,address,department_id,start_date,end_date,active,payroll_enabled,payroll_name,payroll_alias_of,notes'

export default function TeamPage() {
  const { me } = useMe()
  const { lang, tx, tn } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [members, setMembers] = useState<Member[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<Member | null>(null)
  const [payrollSettings, setPayrollSettings] = useState<Member | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [firm, setFirm] = useState('')
  const [departmentId, setDepartmentId] = useState('')
  const [deleting, setDeleting] = useState<Member | null>(null)
  const [removing, setRemoving] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [message, setMessage] = useState('')
  const [page, setPage] = useState(0)
  const { sort, toggle } = useSort<'id' | 'full_name' | 'firm' | 'department' | 'phone' | 'start_date' | 'end_date' | 'active'>({ key: 'id', dir: 'desc' })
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
  const firms = [...new Set(members.flatMap(m => m.firm?.trim() ? [m.firm.trim()] : []))].sort((a, b) => a.localeCompare(b, lang))
  const firmMembers = members.filter(m => (!firm || m.firm?.trim() === firm) && (!departmentId || String(m.department_id ?? '') === departmentId))
  const activeCount = firmMembers.filter(m => m.active).length
  const search = query.trim().toLocaleLowerCase(lang)
  const filtered = firmMembers.filter(m =>
    (!status || (status === 'active') === m.active) &&
    (!search || [m.full_name, m.firm, m.phone, m.email, department(m)]
      .some(value => value?.toLocaleLowerCase(lang).includes(search))))
  const sorted = sortRows(filtered, sort, (m, key) =>
    key === 'department' ? department(m) : key === 'active' ? Number(m.active) : m[key])

  function chooseStatus(value: string) {
    setStatus(value)
    setPage(0)
  }

  async function removeMember() {
    if (!deleting || removing) return
    setRemoving(true)
    setDeleteError('')
    const { data, error } = await supabase.from('team_members').delete().eq('id', deleting.id).select('id').maybeSingle()
    setRemoving(false)
    if (error || !data) {
      setDeleteError(error?.code === '23503'
        ? tx('Bu üye bir sipariş, gider veya kullanıcı kaydına bağlı. Ekip geçmişini korumak için üyeyi pasife alabilirsin.', 'This member is linked to another record. Mark them inactive to keep the team history.')
        : error?.message ?? tx('Üye silinemedi.', 'Could not delete this member.'))
      return
    }
    setMembers(rows => rows.filter(member => member.id !== deleting.id))
    setDeleting(null)
    setPage(0)
    setMessage(tx('Ekip üyesi silindi.', 'Team member deleted.'))
  }

  return <>
    <PageHeader title="Terapi Team" subtitle={tx('Çalışanlar, departmanları ve maaş kartları. Pasif üyeler geçmiş kayıtlarda kalır.', 'Employees, their departments and payroll cards. Inactive members stay on past records.')}>
      <Button onClick={() => setEditing(emptyMember)}><span className="inline-flex items-center gap-1.5"><Plus size={15} />{tx('Üye ekle', 'Add member')}</span></Button>
    </PageHeader>
    {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}
    {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
    <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
      {[
        { key: '', title: tx('Toplam ekip', 'Total team'), count: firmMembers.length, Icon: UsersRound, tone: 'bg-brand-soft text-orange-800' },
        { key: 'active', title: tx('Aktif üyeler', 'Active members'), count: activeCount, Icon: UserCheck, tone: 'bg-green-50 text-green-700' },
        { key: 'inactive', title: tx('Pasif üyeler', 'Inactive members'), count: firmMembers.length - activeCount, Icon: UserMinus, tone: 'bg-gray-100 text-gray-600' },
      ].map(({ key, title, count, Icon, tone }) => <button key={key} type="button" aria-pressed={status === key} onClick={() => chooseStatus(key)}
        className={`flex items-center gap-3 rounded-2xl border bg-white px-4 py-3 text-left ${status === key ? 'border-brand' : 'border-line hover:border-brand/60'}`}>
        <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${tone}`}><Icon size={17} aria-hidden="true" /></span>
        <span><span className="block text-xs text-gray-600">{title}</span><span className="block text-xl font-bold tabular">{loading || error ? '—' : count}</span></span>
      </button>)}
    </div>
    <Card className="mb-3 flex flex-wrap items-center gap-2 p-3">
      <div className="relative min-w-48 flex-1">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" autoComplete="off" className={field + ' w-full pl-9'} value={query} onChange={e => { setQuery(e.target.value); setPage(0) }}
          aria-label={tx('Ekipte ara', 'Search team')} placeholder={tx('Ad, firma, departman veya telefon ara', 'Search name, company, department or phone')} />
      </div>
      <FilterSelect className={field + ' min-w-44 max-w-full'} value={departmentId} onChange={value => { setDepartmentId(value); setPage(0) }} aria-label={tx('Departman', 'Department')}>
        <option value="">{tx('Tüm departmanlar', 'All departments')}</option>
        {departments.map(d => <option key={d.id} value={String(d.id)}>{tn(d.name)}</option>)}
      </FilterSelect>
      <FilterSelect className={field + ' min-w-44 max-w-full'} value={firm} onChange={value => { setFirm(value); setPage(0) }} aria-label={tx('Firma', 'Company')}>
        <option value="">{tx('Tüm firmalar', 'All companies')}</option>
        {firms.map(name => <option key={name}>{name}</option>)}
      </FilterSelect>
      <FilterSelect className={field} value={status} onChange={value => chooseStatus(value)} aria-label={tx('Üye durumu', 'Member status')}>
        <option value="">{tx('Tüm durumlar', 'All statuses')}</option>
        <option value="active">{tx('Aktif', 'Active')}</option>
        <option value="inactive">{tx('Pasif', 'Inactive')}</option>
      </FilterSelect>
    </Card>
    <Card className="overflow-x-auto">
      {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : sorted.length === 0 ? <Empty>{tx('Ekip üyesi bulunamadı.', 'No team members found.')}</Empty> :
        <table className="w-full min-w-[850px] text-sm">
          <THead tint={TINT.team}>
            <SortTh k="id" sort={sort} onSort={sortBy}>ID</SortTh>
            <SortTh k="full_name" sort={sort} onSort={sortBy} firstDir="asc">{tx('Ad soyad', 'Full name')}</SortTh>
            <SortTh k="firm" sort={sort} onSort={sortBy} firstDir="asc">{tx('Firma', 'Company')}</SortTh>
            <SortTh k="department" sort={sort} onSort={sortBy} firstDir="asc">{tx('Departman', 'Department')}</SortTh>
            <SortTh k="phone" sort={sort} onSort={sortBy} firstDir="asc">{tx('Telefon', 'Phone')}</SortTh>
            <SortTh k="start_date" sort={sort} onSort={sortBy}>{tx('Başlangıç', 'Start date')}</SortTh>
            <SortTh k="end_date" sort={sort} onSort={sortBy}>{tx('Ayrılış', 'End date')}</SortTh>
            <SortTh k="active" sort={sort} onSort={sortBy}>{tx('Durum', 'Status')}</SortTh>
            <th className={th}><span className="sr-only">{tx('İşlemler', 'Actions')}</span></th>
          </THead>
          <tbody>{sorted.slice(page * DEFAULT_PAGE_SIZE, (page + 1) * DEFAULT_PAGE_SIZE).map(m => (
            <tr key={m.id} className="border-t border-hairline hover:bg-bg">
              <td className="px-3 py-2 tabular">{m.id}</td>
              <td className="px-3 py-2 font-semibold">{m.full_name}</td>
              <td className="px-3 py-2">{m.firm || '—'}</td>
              <td className="px-3 py-2">{department(m) || '—'}</td>
              <td className="px-3 py-2 tabular whitespace-nowrap">{m.phone ? <a className="hover:text-brand hover:underline" href={'tel:' + m.phone}>{m.phone}</a> : '—'}</td>
              <td className="px-3 py-2 tabular whitespace-nowrap">{fmtDate(m.start_date, lang)}</td>
              <td className="px-3 py-2 tabular whitespace-nowrap">{fmtDate(m.end_date, lang)}</td>
              <td className="px-3 py-2"><Badge tone={m.active ? 'green' : 'gray'}>{m.active ? tx('Aktif', 'Active') : tx('Pasif', 'Inactive')}</Badge></td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                <div className="inline-flex items-center gap-0.5">
                {m.payroll_alias_of == null && <button type="button"
                  className={`grid size-7 place-items-center rounded-lg hover:bg-emerald-50 ${m.payroll_enabled ? 'text-emerald-700' : 'text-muted'}`}
                  onClick={() => setPayrollSettings(m)} title={tx('Maaş ayarlarını düzenle', 'Edit payroll settings')}
                  aria-label={`${m.full_name} · ${tx('Maaş ayarlarını düzenle', 'Edit payroll settings')}`}>
                  <DollarSign size={13} strokeWidth={1.5} aria-hidden="true" />
                </button>}
                <button type="button" className="p-1.5 rounded-lg text-muted hover:bg-brand-soft hover:text-brand"
                onClick={() => setEditing(m)} aria-label={tx('Düzenle', 'Edit') + ' ' + m.full_name}><Pencil size={15} /></button>
                <button type="button" className="p-1.5 rounded-lg text-muted hover:bg-red-50 hover:text-red-700"
                  onClick={() => { setMessage(''); setDeleteError(''); setDeleting(m) }} aria-label={tx('Sil', 'Delete') + ' ' + m.full_name}><Trash2 size={15} /></button>
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>}
    </Card>
    <Pager page={page} size={DEFAULT_PAGE_SIZE} total={sorted.length} onPage={setPage} />
    {deleting && <Modal title={tx('Ekip üyesini sil', 'Delete team member')} tint={TINT.team}
      onClose={() => { if (!removing) setDeleting(null) }} footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" disabled={removing} onClick={() => setDeleting(null)}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button variant="danger" disabled={removing} onClick={removeMember}>{tx('Evet, sil', 'Yes, delete')}</Button>
      </div>}>
      <p className="text-sm"><strong>{deleting.full_name}</strong> {tx('ekipten silinsin mi? Bu işlem geri alınamaz.', 'will be removed from the team. This cannot be undone.')}</p>
      {deleteError && <Notice tone="red">{deleteError}</Notice>}
    </Modal>}
    {editing && <MemberForm member={editing} departments={departments} onClose={() => setEditing(null)} onSaved={member => {
      setMembers(rows => rows.some(row => row.id === member.id) ? rows.map(row => row.id === member.id ? member : row) : [...rows, member])
      setPage(0)
      setEditing(null)
    }} />}
    {payrollSettings && <MemberPayrollForm member={payrollSettings} onClose={() => setPayrollSettings(null)} onSaved={member => {
      setMembers(rows => rows.map(row => row.id === member.id ? member : row))
      setPayrollSettings(null)
      setMessage(tx('Maaş ayarları kaydedildi.', 'Payroll settings saved.'))
    }} />}
  </>
}

function MemberPayrollForm({ member, onClose, onSaved }: { member: Member; onClose: () => void; onSaved: (member: Member) => void }) {
  const { tx } = useLang()
  const [name, setName] = useState(member.payroll_name ?? '')
  const [enabled, setEnabled] = useState(member.payroll_enabled)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  return <Modal title={`${member.full_name} · ${tx('Maaş ayarları', 'Payroll settings')}`} onClose={() => { if (!busy) onClose() }}>
    <form className="space-y-3" onSubmit={async event => {
      event.preventDefault()
      if (busy) return
      setBusy(true); setError('')
      const result = await createClient().from('team_members')
        .update({ payroll_name: name.trim() || null, payroll_enabled: enabled })
        .eq('id', member.id).is('payroll_alias_of', null).select(columns).single()
      setBusy(false)
      if (result.error) { setError(result.error.message); return }
      onSaved(result.data)
    }}>
      <label className="grid gap-1 text-sm">{tx('Maaş listesinde görünen ad', 'Payroll display name')}
        <input className={field} placeholder={member.full_name} maxLength={160} value={name} disabled={busy} onChange={event => setName(event.target.value)} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="accent-brand" checked={enabled} disabled={busy} onChange={event => setEnabled(event.target.checked)} />
        {tx('Maaş listesine dahil et', 'Include in payroll')}
      </label>
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button type="submit" disabled={busy}>{tx('Kaydet', 'Save')}</Button>
      </div>
    </form>
  </Modal>
}

function MemberForm({ member, departments, onClose, onSaved }: {
  member: Member; departments: Department[]; onClose: () => void; onSaved: (member: Member) => void
}) {
  const { tx, tn } = useLang()
  const [form, setForm] = useState(member)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const change = <K extends keyof Member>(key: K, value: Member[K]) => setForm(current => ({ ...current, [key]: value }))

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || !form.full_name.trim()) return
    setSaving(true)
    setError('')
    const { id, payroll_alias_of, ...values } = form
    void payroll_alias_of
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
    tint={TINT.team} footer={<div className="ml-auto flex gap-2">
      <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
      <Button type="submit" form="team-member-form" disabled={saving}>{tx('Kaydet', 'Save')}</Button>
    </div>}>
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
          <option value="">—</option>{departments.map(d => <option key={d.id} value={d.id}>{tn(d.name)}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">{tx('Durum', 'Status')}
        <select className={field} value={String(form.active)} onChange={e => change('active', e.target.value === 'true')}>
          <option value="true">{tx('Aktif', 'Active')}</option><option value="false">{tx('Pasif', 'Inactive')}</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" className="accent-brand" checked={form.payroll_enabled}
          onChange={e => change('payroll_enabled', e.target.checked)} />
        {tx('Maaş listesine dahil et', 'Include in payroll')}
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
