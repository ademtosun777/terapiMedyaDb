'use client'

import { DateInput } from '@/components/DateInput'

import { useEffect, useMemo, useState } from 'react'
import { Building2, UserRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useLang } from '@/lib/i18n'
import { TINT } from '@/lib/format'
import { Button, Modal, Notice, field } from '@/components/ui'
import { LookupSelect, type Lookup } from '@/components/LookupSelect'

export type CompanyRow = {
  id: number; name: string; website: string | null; notes: string | null; since: string | null
  active: boolean; sector_id: number | null; country_id: number | null; city_id: number | null; source_id: number | null
  legal_name: string | null; tax_number: string | null; tax_office: string | null; address: string | null
  e_invoice: boolean; e_archive: boolean
}
export type ContactRow = {
  id: number; full_name: string; phone: string | null; email: string | null; notes: string | null
  is_primary: boolean; is_accounting?: boolean; is_authorized?: boolean; company_count: number
}

const friendly = (msg: string, tx: (a: string, b: string) => string) =>
  msg.includes('companies_name_uq') ? tx('Bu adla bir müşteri zaten var.', 'A customer with this name already exists.') : msg

/** Müşteri ekle / düzenle. onSaved gets the company id. prefill: starting values of a new customer (e.g. from a web lead). */
export function CustomerForm({ company, prefill, onClose, onSaved }: {
  company?: CompanyRow | null; prefill?: { name: string; notes: string; sectorName?: string }; onClose: () => void; onSaved: (id: number, text: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const { tx } = useLang()
  const editing = !!company
  const [lookups, setLookups] = useState<(Lookup & { type: string })[]>([])
  const [name, setName] = useState(company?.name ?? prefill?.name ?? '')
  const [sector, setSector] = useState<number | null>(company?.sector_id ?? null)
  const [country, setCountry] = useState<number | null>(company?.country_id ?? null)
  const [city, setCity] = useState<number | null>(company?.city_id ?? null)
  const [source, setSource] = useState<number | null>(company?.source_id ?? null)
  const [since, setSince] = useState(company?.since ?? new Date().toLocaleDateString('sv-SE'))
  const [website, setWebsite] = useState(company?.website ?? '')
  const [notes, setNotes] = useState(company?.notes ?? prefill?.notes ?? '')
  const [active, setActive] = useState(company?.active ?? true)
  const [legalName, setLegalName] = useState(company?.legal_name ?? '')
  const [taxNumber, setTaxNumber] = useState(company?.tax_number ?? '')
  const [taxOffice, setTaxOffice] = useState(company?.tax_office ?? '')
  const [address, setAddress] = useState(company?.address ?? '')
  const [eInvoice, setEInvoice] = useState(company?.e_invoice ?? false)
  const [eArchive, setEArchive] = useState(company?.e_archive ?? false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const prefilled = !!prefill
  const sectorName = prefill?.sectorName
  useEffect(() => {
    supabase.from('lookups').select('id, name, parent_id, type').in('type', ['sector', 'country', 'city', 'customer_source'])
      .eq('active', true).order('sort_order').order('name').then(({ data }) => {
        const rows = (data ?? []) as (Lookup & { type: string })[]
        setLookups(rows)
        // New customer: Türkiye and Referans by default.
        if (!company) setCountry(c => c ?? rows.find(r => r.type === 'country' && r.name === 'Türkiye')?.id ?? null)
        // A web lead is not a referral: its source stays empty for the user to pick.
        if (!company && sectorName) setSector(s => s ?? rows.find(r => r.type === 'sector' && r.name === sectorName)?.id ?? null)
        if (!company && !prefilled) setSource(s => s ?? rows.find(r => r.type === 'customer_source' && r.name === 'Referans')?.id ?? null)
      })
  }, [supabase, company, prefilled, sectorName])

  const of = (t: string) => lookups.filter(l => l.type === t)
  const added = (t: string) => (row: Lookup) => setLookups(l => [...l, { ...row, type: t }].sort((a, b) => a.name.localeCompare(b.name, 'tr')))

  async function save() {
    if (!name.trim()) return setError(tx('Müşteri adını yazın.', 'Enter the customer name.'))
    const vkn = taxNumber.replace(/\s/g, '')
    if (vkn && !/^\d{10,11}$/.test(vkn) && !/^\d{15}$/.test(vkn)) return setError(tx('Vergi no 10 haneli (VKN) ya da 11 haneli (TCKN) olmalı.', 'Tax number must be 10 digits (VKN) or 11 digits (TCKN).'))
    setSaving(true); setError('')
    const row = {
      name, sector_id: sector, country_id: country, city_id: city, source_id: source, since: since || null, website, notes, active,
      legal_name: legalName.trim() || null, tax_number: vkn || null, tax_office: taxOffice.trim() || null,
      address: address.trim() || null, e_invoice: eInvoice, e_archive: eArchive
    }
    const res = editing
      ? await supabase.from('companies').update(row).eq('id', company!.id).select('id').single()
      : await supabase.from('companies').insert(row).select('id').single()
    setSaving(false)
    if (res.error) return setError(friendly(res.error.message, tx))
    onSaved(res.data.id, editing ? tx('Müşteri güncellendi.', 'Customer updated.') : tx('Müşteri eklendi.', 'Customer added.'))
  }

  const label = 'text-xs font-semibold block'
  return (
    <Modal title={editing ? tx('Müşteriyi düzenle', 'Edit customer') : tx('Müşteri ekle', 'Add customer')}
      icon={<Building2 size={16} color="var(--brand)" />} tint={TINT.customers} onClose={onClose}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>
      </div>}>
      <label className={label}>{tx('Müşteri adı', 'Customer name')} *
        <input value={name} onChange={e => setName(e.target.value)} className={`${field} w-full mt-1`} autoFocus />
      </label>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className={label}>{tx('Sektör', 'Sector')}
          <LookupSelect type="sector" options={of('sector')} value={sector} onChange={setSector} onAdded={added('sector')} />
        </label>
        <label className={label}>{tx('Ülke', 'Country')}
          <LookupSelect type="country" options={of('country')} value={country} onChange={v => { setCountry(v); setCity(null) }} onAdded={added('country')} />
        </label>
        <label className={label}>{tx('Şehir', 'City')}
          <LookupSelect type="city" options={of('city').filter(c => c.parent_id === country)} value={city} onChange={setCity}
            parentId={country} disabled={!country} onAdded={added('city')} />
        </label>
      </div>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className={label}>{tx('Kaynak', 'Source')}
          <select value={source ?? ''} onChange={e => setSource(Number(e.target.value) || null)} className={`${field} w-full mt-1`}>
            <option value="">—</option>
            {of('customer_source').map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className={label}>{tx('Müşteri olduğu tarih', 'Customer since')}
          <DateInput value={since ?? ''} onChange={e => setSince(e.target.value)} className={`${field} w-full mt-1`} />
        </label>
        <label className={label}>{tx('Web sitesi', 'Website')}
          <input value={website} onChange={e => setWebsite(e.target.value)} placeholder="ornekklinik.com" className={`${field} w-full mt-1`} />
        </label>
      </div>
      <div className="rounded-xl bg-blue-50 p-3 space-y-3">
        <p className="text-xs font-semibold text-muted">{tx('Fatura bilgileri', 'Invoice details')}</p>
        <label className={label}>{tx('Ticari unvan', 'Legal name')}
          <input value={legalName} onChange={e => setLegalName(e.target.value)} className={`${field} w-full mt-1 bg-white`} />
        </label>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className={label}>{tx('Vergi no / TCKN', 'Tax number')}
            <input value={taxNumber} onChange={e => setTaxNumber(e.target.value)} inputMode="numeric" className={`${field} w-full mt-1 bg-white tabular`} />
          </label>
          <label className={label}>{tx('Vergi dairesi', 'Tax office')}
            <input value={taxOffice} onChange={e => setTaxOffice(e.target.value)} className={`${field} w-full mt-1 bg-white`} />
          </label>
        </div>
        <label className={label}>{tx('Fatura adresi', 'Billing address')}
          <textarea value={address} onChange={e => setAddress(e.target.value)} rows={2} className={`${field} w-full mt-1 bg-white`} />
        </label>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={eInvoice} onChange={e => setEInvoice(e.target.checked)} /> {tx('e-Fatura mükellefi', 'e-Invoice registered')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={eArchive} onChange={e => setEArchive(e.target.checked)} /> e-Arşiv</label>
        </div>
      </div>
      <label className={label}>{tx('Not (ör. referans)', 'Note (e.g. referral)')}
        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} className={`${field} w-full mt-1`} />
      </label>
      {editing && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />
          {tx('Aktif müşteri', 'Active customer')}
          {!active && <span className="text-xs text-muted">{tx('(listede pasif olarak görünür, kayıtları silinmez)', '(shown as inactive, nothing is deleted)')}</span>}
        </label>
      )}
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}

/** Kişi ekle / düzenle for a company. A new person can also be an existing contact (e.g. one person, several clinics). */
export function ContactForm({ companyId, contact, prefill, hasPrimary, removeOnly = false, companyName, onClose, onSaved }: {
  companyId: number; contact?: ContactRow | null; hasPrimary: boolean
  prefill?: { name: string; phone: string; email: string }
  removeOnly?: boolean; companyName?: string
  onClose: () => void; onSaved: (text: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const { tx } = useLang()
  const editing = !!contact
  const [name, setName] = useState(contact?.full_name ?? prefill?.name ?? '')
  const [phone, setPhone] = useState(contact?.phone ?? prefill?.phone ?? '')
  const [email, setEmail] = useState(contact?.email ?? prefill?.email ?? '')
  const [notes, setNotes] = useState(contact?.notes ?? '')
  const [primary, setPrimary] = useState(contact?.is_primary ?? !hasPrimary)
  const [accounting, setAccounting] = useState(contact?.is_accounting ?? false)
  const [authorized, setAuthorized] = useState(contact?.is_authorized ?? false)
  const [existing, setExisting] = useState<{ id: number; full_name: string; phone: string | null }[]>([])
  const [linkId, setLinkId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [error, setError] = useState('')

  // Suggest existing people while typing a new name.
  useEffect(() => {
    if (editing || name.trim().length < 3) return
    let live = true
    const t = setTimeout(() => {
      supabase.from('contacts').select('id, full_name, phone').ilike('full_name', `%${name.trim()}%`).limit(5)
        .then(({ data }) => { if (live) setExisting(data ?? []) })
    }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [supabase, name, editing])

  async function setMainOnly() {
    // Only one main contact: clear the others first.
    if (primary) await supabase.from('company_contacts').update({ is_primary: false }).eq('company_id', companyId).neq('contact_id', contact?.id ?? linkId ?? -1)
  }

  async function save() {
    setError('')
    if (!linkId && !name.trim()) return setError(tx('Kişinin adını yazın.', 'Enter the person’s name.'))
    setSaving(true)
    let contactId = contact?.id ?? linkId
    if (editing || !linkId) {
      const row = { full_name: name, phone, email, notes }
      const res = editing
        ? await supabase.from('contacts').update(row).eq('id', contact!.id).select('id').single()
        : await supabase.from('contacts').insert(row).select('id').single()
      if (res.error) { setSaving(false); return setError(res.error.message) }
      contactId = res.data.id
    }
    await setMainOnly()
    const link = editing
      ? await supabase.from('company_contacts').update({ is_primary: primary, is_accounting: accounting, is_authorized: authorized }).eq('company_id', companyId).eq('contact_id', contactId!)
      : await supabase.from('company_contacts').insert({ company_id: companyId, contact_id: contactId!, is_primary: primary, is_accounting: accounting, is_authorized: authorized })
    setSaving(false)
    if (link.error) return setError(link.error.code === '23505' ? tx('Bu kişi zaten bu müşteriye bağlı.', 'This person is already linked to this customer.') : link.error.message)
    onSaved(editing ? tx('Kişi güncellendi.', 'Contact updated.') : tx('Kişi eklendi.', 'Contact added.'))
  }

  async function remove() {
    if (!contact || saving) return
    setSaving(true)
    setError('')
    const { data, error } = await supabase.from('company_contacts').delete().eq('company_id', companyId)
      .eq('contact_id', contact.id).select('contact_id').maybeSingle()
    setSaving(false)
    if (error || !data) return setError(error?.message ?? tx('Müşteri bağlantısı bulunamadı.', 'Customer link not found.'))
    onSaved(tx('Kişi bu müşteriden çıkarıldı.', 'Contact removed from this customer.'))
  }

  if (removeOnly && contact) return (
    <Modal title={tx('Yetkiliyi müşteriden çıkar', 'Remove contact from customer')} onClose={() => { if (!saving) onClose() }}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button variant="danger" onClick={remove} disabled={saving}>{tx('Evet, çıkar', 'Yes, remove')}</Button>
      </div>}>
      <p className="text-sm font-semibold">{contact.full_name}{companyName && ' · ' + companyName}</p>
      <p className="text-sm text-gray-600">{tx('Yetkilinin bu firmayla olan bağlantısı kaldırılacak.', 'The contact’s link to this company will be removed.')}</p>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )

  const label = 'text-xs font-semibold block'
  const linked = existing.find(x => x.id === linkId)
  return (
    <Modal title={editing ? tx('Kişiyi düzenle', 'Edit contact') : tx('Kişi ekle', 'Add contact')}
      icon={<UserRound size={16} color="var(--brand)" />} tint={TINT.customers} onClose={onClose}
      footer={<>
        {editing && (confirmRemove ? (
          <>
            <span className="text-sm text-red-500">{tx('Bu müşteriden çıkarılsın mı?', 'Remove from this customer?')}</span>
            <Button variant="ghost" onClick={() => setConfirmRemove(false)} disabled={saving}>{tx('Hayır', 'No')}</Button>
            <Button variant="danger" onClick={remove} disabled={saving}>{tx('Evet', 'Yes')}</Button>
          </>
        ) : (
          <button onClick={() => setConfirmRemove(true)} className="text-sm text-red-500 hover:underline">{tx('Müşteriden çıkar', 'Remove from customer')}</button>
        ))}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
          <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>
        </div>
      </>}>
      {linked ? (
        <Notice tone="green">
          {tx(`Mevcut kişi bağlanacak: ${linked.full_name}`, `Existing person will be linked: ${linked.full_name}`)}{' '}
          <button className="underline ml-1" onClick={() => setLinkId(null)}>{tx('vazgeç', 'undo')}</button>
        </Notice>
      ) : (
        <>
          <label className={label}>{tx('Ad soyad', 'Full name')} *
            <input value={name} onChange={e => setName(e.target.value)} className={`${field} w-full mt-1`} autoFocus />
          </label>
          {!editing && existing.length > 0 && (
            <div className="text-xs rounded-xl bg-bg px-3 py-2">
              <p className="text-muted mb-1">{tx('Bu kişi zaten kayıtlı olabilir:', 'This person may already exist:')}</p>
              {existing.map(x => (
                <button key={x.id} type="button" onClick={() => setLinkId(x.id)} className="block text-brand hover:underline">
                  {x.full_name}{x.phone ? ` · ${x.phone}` : ''} — {tx('bunu bağla', 'link this one')}
                </button>
              ))}
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            <label className={label}>{tx('Telefon', 'Phone')}
              <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+90 5xx xxx xx xx" className={`${field} w-full mt-1`} />
            </label>
            <label className={label}>{tx('E-posta', 'E-mail')}
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} className={`${field} w-full mt-1`} />
            </label>
          </div>
          <label className={label}>{tx('Not', 'Note')}
            <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={tx('ör. klinik sahibi, muhasebe', 'e.g. clinic owner, accounting')} className={`${field} w-full mt-1`} />
          </label>
          {editing && contact!.company_count > 1 && (
            <p className="text-[11px] text-muted">{tx(`Bu kişi ${contact!.company_count} müşteriye bağlı; bilgileri hepsinde değişir.`, `This person is linked to ${contact!.company_count} customers; changes apply to all.`)}</p>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={primary} onChange={e => setPrimary(e.target.checked)} />{tx('Firma Ana Yetkilisi', 'Primary Company Contact')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={authorized} onChange={e => setAuthorized(e.target.checked)} />{tx('Firma Yetkilisi', 'Company Contact')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={accounting} onChange={e => setAccounting(e.target.checked)} />{tx('Muhasebe', 'Accounting')}</label>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}
