'use client'

import { useEffect, useMemo, useState } from 'react'
import { FilterSelect } from '@/components/FilterSelect'
import Link from 'next/link'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { ContactForm, type ContactRow } from '@/components/CustomerForms'
import { PagedRows } from '@/components/Pager'
import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, THead, field, th } from '@/components/ui'
import { TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { canFinance, useMe } from '@/lib/me'
import { mailLink } from '@/lib/mail'
import { createClient } from '@/lib/supabase/client'

type Company = { id: number; name: string }
type LinkRow = {
  company_id: number; contact_id: number; is_primary: boolean; is_accounting: boolean; is_authorized: boolean
  contact: Omit<ContactRow, 'is_primary' | 'company_count'>
}
type Editor = { companyId: number; contact?: ContactRow; removeOnly?: boolean }

export default function ContactsPage() {
  const { lang, tx } = useLang()
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const supabase = useMemo(() => createClient(), [])
  const [companies, setCompanies] = useState<Company[]>([])
  const [links, setLinks] = useState<LinkRow[]>([])
  const [query, setQuery] = useState('')
  const [companyId] = useState('')
  const [position, setPosition] = useState('')
  const [choosing, setChoosing] = useState(false)
  const [candidate, setCandidate] = useState('')
  const [editing, setEditing] = useState<Editor | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [revision, setRevision] = useState(0)
  const { sort, toggle } = useSort<'id' | 'person' | 'company' | 'phone' | 'email' | 'primary'>({ key: 'person', dir: 'asc' })

  useEffect(() => {
    let live = true
    Promise.all([
      supabase.from('companies').select('id,name').order('name'),
      supabase.from('company_contacts').select('company_id,contact_id,is_primary,is_accounting,is_authorized,contact:contacts!inner(id,full_name,phone,email,notes)').order('company_id').order('contact_id'),
    ]).then(([firms, people]) => {
      if (!live) return
      setError(firms.error?.message ?? people.error?.message ?? '')
      setCompanies(firms.data ?? [])
      setLinks((people.data ?? []) as unknown as LinkRow[])
      setLoading(false)
    })
    return () => { live = false }
  }, [supabase, revision])

  const names = new Map(companies.map(company => [company.id, company.name]))
  const companyCounts = new Map<number, number>()
  for (const row of links) companyCounts.set(row.contact_id, (companyCounts.get(row.contact_id) ?? 0) + 1)
  function openContact(row: LinkRow, removeOnly = false) {
    setEditing({
      companyId: row.company_id,
      contact: { ...row.contact, is_primary: row.is_primary, company_count: companyCounts.get(row.contact_id) ?? 1 },
      removeOnly,
    })
  }

  const search = query.trim().toLocaleLowerCase(lang)
  const filtered = links.filter(row =>
    (!position || (position === 'primary' ? row.is_primary : position === 'accounting' ? row.is_accounting : row.is_authorized))
    && (!search || [row.contact.full_name, row.contact.phone, row.contact.email, names.get(row.company_id)]
      .some(value => value?.toLocaleLowerCase(lang).includes(search))),
  )
  const rows = sortRows(filtered, sort, (row, key) => ({
    id: row.contact_id, person: row.contact.full_name, company: names.get(row.company_id),
    phone: row.contact.phone, email: row.contact.email, primary: Number(row.is_primary),
  })[key])

  return <>
    <PageHeader title={tx('Yetkililer', 'Contacts')} subtitle={tx('Müşteri firmalardaki görüştüğümüz kişiler ve rolleri.', 'The people we deal with at customer companies, and their roles.')}>
      {finance && <Button disabled={loading || Boolean(error)} onClick={() => { setCandidate(companyId); setChoosing(true) }}>
        <span className="inline-flex items-center gap-1.5"><Plus size={15} />{tx('Yetkili ekle', 'Add contact')}</span>
      </Button>}
    </PageHeader>
    {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
    {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}
    <div className="bg-white rounded-2xl border border-line p-3 mb-3 flex flex-wrap items-center gap-2">
      <input type="search" autoComplete="off" className={field + ' min-w-56 flex-1'} value={query} onChange={e => setQuery(e.target.value)}
        aria-label={tx('Yetkili ara', 'Search contacts')} placeholder={tx('Ad, firma, telefon veya e-posta ara', 'Search name, company, phone or email')} />
      <FilterSelect className={field + ' max-w-full'} value={position} onChange={value => setPosition(value)} aria-label={tx('Firma pozisyonu', 'Company position')}>
        <option value="">{tx('Tüm pozisyonlar', 'All positions')}</option>
        <option value="primary">{tx('Firma Ana Yetkilisi', 'Primary Company Contact')}</option>
        <option value="authorized">{tx('Firma Yetkilisi', 'Company Contact')}</option>
        <option value="accounting">{tx('Muhasebe', 'Accounting')}</option>
      </FilterSelect>
    </div>
    <Card className="overflow-x-auto">
      {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : rows.length ? (
        <table className="w-full min-w-[680px] text-sm">
          <THead tint={TINT.customers}>
            <SortTh k="id" sort={sort} onSort={toggle}>{tx('ID', 'ID')}</SortTh>
            <SortTh k="person" sort={sort} onSort={toggle} firstDir="asc">{tx('Ad soyad', 'Full name')}</SortTh>
            <SortTh k="company" sort={sort} onSort={toggle} firstDir="asc">{tx('Müşteri', 'Customer')}</SortTh>
            <SortTh k="phone" sort={sort} onSort={toggle} firstDir="asc">{tx('Telefon', 'Phone')}</SortTh>
            <SortTh k="email" sort={sort} onSort={toggle} firstDir="asc">{tx('E-posta', 'Email')}</SortTh>
            <SortTh k="primary" sort={sort} onSort={toggle} className={th + ' [&>button]:text-left'}>{tx('Firma Ana Yetkilisi', 'Primary Company Contact')}</SortTh>
            {finance && <th className={th}><span className="sr-only">{tx('Düzenle', 'Edit')}</span></th>}
          </THead>
          <PagedRows key={[query, position, sort.key, sort.dir].join('|')} rows={rows} columns={finance ? 7 : 6} render={row => (
            <tr key={row.company_id + ':' + row.contact_id} className="border-t border-hairline hover:bg-bg">
              <td className="px-3 py-2 text-xs tabular text-muted whitespace-nowrap">#{row.contact_id}</td>
              <td className="px-3 py-2 font-semibold"><Link className="hover:text-brand" href={'/yetkililer/' + row.contact_id}>{row.contact.full_name}</Link></td>
              <td className="px-3 py-2"><Link className="hover:text-brand" href={'/musteriler/' + row.company_id}>{names.get(row.company_id) ?? '—'}</Link></td>
              <td className="px-3 py-2">{row.contact.phone ? <a className="hover:text-brand" href={'tel:' + row.contact.phone}>{row.contact.phone}</a> : '—'}</td>
              <td className="px-3 py-2">{row.contact.email ? <a className="hover:text-brand" {...mailLink(row.contact.email)}>{row.contact.email}</a> : '—'}</td>
              <td className="px-3 py-2">{row.is_primary ? <Badge tone="brand">{tx('Firma Ana Yetkilisi', 'Primary Company Contact')}</Badge> : '—'}</td>
              {finance && <td className="px-2 py-2 text-right whitespace-nowrap"><button type="button"
                className="rounded-lg p-1.5 text-muted hover:bg-brand-soft hover:text-brand"
                aria-label={tx('Yetkiliyi düzenle', 'Edit contact')}
                onClick={() => openContact(row)}>
                <Pencil size={15} />
              </button>
                <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-red-700"
                  aria-label={tx('Yetkiliyi müşteriden çıkar', 'Remove contact from customer')}
                  title={tx('Yetkiliyi müşteriden çıkar', 'Remove contact from customer')}
                  onClick={() => openContact(row, true)}><Trash2 size={15} /></button>
              </td>}
            </tr>
          )} />
        </table>
      ) : !error && <Empty>{tx('Yetkili bulunamadı.', 'No contacts found.')}</Empty>}
    </Card>
    {choosing && finance && <Modal title={tx('Yetkili ekle', 'Add contact')} onClose={() => setChoosing(false)}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={() => setChoosing(false)}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button disabled={!candidate} onClick={() => { setChoosing(false); setEditing({ companyId: Number(candidate) }) }}>{tx('Devam et', 'Continue')}</Button>
      </div>}>
      <label className="grid gap-1 text-sm">{tx('Bağlanacak müşteri', 'Customer to link')}
        <select className={field} value={candidate} onChange={e => setCandidate(e.target.value)}>
          <option value="">{tx('Müşteri seçin', 'Choose a customer')}</option>
          {companies.map(company => <option key={company.id} value={company.id}>{company.name}</option>)}
        </select>
      </label>
    </Modal>}
    {editing && finance && <ContactForm companyId={editing.companyId} contact={editing.contact}
      removeOnly={editing.removeOnly} companyName={names.get(editing.companyId)}
      hasPrimary={links.some(row => row.company_id === editing.companyId && row.is_primary)}
      onClose={() => setEditing(null)}
      onSaved={text => { setEditing(null); setMessage(text); setRevision(value => value + 1) }} />}
  </>
}
