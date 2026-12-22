'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Building2, Mail, MessageCircle, Pencil, Phone, Search, Trash2, UserPlus } from 'lucide-react'
import { ContactForm, CustomerForm } from '@/components/CustomerForms'
import { LeadForm } from '@/components/LeadForm'
import { LEAD_DETAILS, LEAD_DETAIL_KEYS, LEAD_SERVICE, leadSummary, type Lead } from '@/lib/leads'
import { canFinance, useMe } from '@/lib/me'
import { Badge, Card, Empty, Notice, PageHeader, field } from '@/components/ui'
import { useLang } from '@/lib/i18n'
import { mailLink } from '@/lib/mail'
import { createClient } from '@/lib/supabase/client'

const STATUS: Record<string, { tr: string; en: string; tone: 'brand' | 'blue' | 'amber' | 'green' | 'red' | 'gray' }> = {
  new: { tr: 'Yeni', en: 'New', tone: 'brand' },
  mailed: { tr: 'Mail gönderildi', en: 'Email sent', tone: 'blue' },
  called: { tr: 'Arandı', en: 'Called', tone: 'blue' },
  contacted: { tr: 'Görüşüldü', en: 'Contacted', tone: 'blue' },
  proposal: { tr: 'Teklif verildi', en: 'Proposal sent', tone: 'amber' },
  won: { tr: 'Kazanıldı', en: 'Won', tone: 'green' },
  lost: { tr: 'Kaybedildi', en: 'Lost', tone: 'gray' },
  spam: { tr: 'Spam', en: 'Spam', tone: 'red' },
}

const iconButton = 'grid size-8 place-items-center rounded-lg hover:bg-bg'

export default function LeadsPage() {
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx } = useLang()
  const { me } = useMe()
  const role = me?.role
  const [rows, setRows] = useState<Lead[] | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Lead | null>(null)
  // Lead → customer: first the customer form, then (once saved) the contact form for the person who wrote.
  const [converting, setConverting] = useState<{ lead: Lead; companyId?: number } | null>(null)
  const [message, setMessage] = useState<{ text: string; companyId?: number } | null>(null)

  useEffect(() => {
    supabase.from('web_leads').select('*').order('created_at', { ascending: false }).limit(500).then(({ data, error }) => {
      if (error) setError(error.message)
      setRows((data as Lead[]) ?? [])
    })
  }, [supabase])

  async function update(id: number, patch: Partial<Lead>) {
    setRows(r => r?.map(x => (x.id === id ? { ...x, ...patch } : x)) ?? null)
    const { error } = await supabase.from('web_leads').update(patch).eq('id', id)
    if (error) setError(error.message)
  }

  async function remove(r: Lead) {
    if (!confirm(tx(`${r.name} talebi kalıcı olarak silinsin mi? Bu işlem geri alınamaz.`, `Delete the lead from ${r.name} permanently? This cannot be undone.`))) return
    const { error } = await supabase.from('web_leads').delete().eq('id', r.id)
    if (error) return setError(error.message)
    setRows(x => x?.filter(y => y.id !== r.id) ?? null)
  }

  const needle = query.toLocaleLowerCase('tr').trim()
  const list = (rows ?? []).filter(r => (!status || r.status === status)
    && (!needle || [r.name, r.phone, r.email, r.company, r.message].some(v => v?.toLocaleLowerCase('tr').includes(needle))))
  const fresh = (rows ?? []).filter(r => r.status === 'new').length

  return <>
    <PageHeader title={tx('Web Talepleri', 'Web Leads')}
      subtitle={tx(`terapimedya.com ve terapimedia.com teklif formundan gelen talepler. ${fresh} yeni talep.`, `Quote requests from terapimedya.com and terapimedia.com. ${fresh} new.`)} />
    {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}
    {message && <div className="mb-3"><Notice tone="green">{message.text}
      {message.companyId && <> <Link className="underline" href={`/musteriler/${message.companyId}`}>{tx('Müşteri kartını aç', 'Open customer')}</Link></>}</Notice></div>}
    {editing && <LeadForm key={editing.id} lead={editing} onClose={() => setEditing(null)} onSaved={saved => {
      setRows(x => x?.map(y => (y.id === saved.id ? saved : y)) ?? null)
      setEditing(null); setMessage({ text: tx('Talep güncellendi.', 'Lead updated.') })
    }} />}
    {converting && !converting.companyId && <CustomerForm onClose={() => setConverting(null)}
      prefill={{ name: converting.lead.company ?? converting.lead.name, notes: leadSummary(converting.lead), sectorName: converting.lead.sector === 'dental' ? 'Ağız ve Diş Sağlığı' : undefined }}
      onSaved={(companyId, text) => {
        setConverting({ lead: converting.lead, companyId })
        setMessage({ text, companyId })
        update(converting.lead.id, { company_id: companyId, status: 'won' })
      }} />}
    {converting?.companyId && <ContactForm companyId={converting.companyId} hasPrimary={false} onClose={() => setConverting(null)}
      prefill={{ name: converting.lead.name, phone: converting.lead.phone, email: converting.lead.email ?? '' }}
      onSaved={() => { setMessage({ text: tx('Müşteri ve yetkili kişi eklendi.', 'Customer and contact added.'), companyId: converting.companyId }); setConverting(null) }} />}
    <Card className="mb-3 flex flex-wrap items-center gap-2 p-3">
      <div className="relative min-w-56 flex-1">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" className={`${field} w-full pl-9`} value={query} onChange={e => setQuery(e.target.value)}
          placeholder={tx('İsim, telefon, firma ara', 'Search name, phone, company')} aria-label={tx('Ara', 'Search')} />
      </div>
      <select className={`${field} w-48`} value={status} onChange={e => setStatus(e.target.value)} aria-label={tx('Durum', 'Status')}>
        <option value="">{tx('Tüm durumlar', 'All statuses')}</option>
        {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{lang === 'tr' ? v.tr : v.en}</option>)}
      </select>
    </Card>

    {rows && !list.length && <Empty>{tx('Henüz talep yok.', 'No leads yet.')}</Empty>}
    <div className="grid gap-3 lg:grid-cols-2">
      {list.map(r => {
        const s = STATUS[r.status] ?? STATUS.new
        const wa = r.phone.replace(/\D/g, '')
        return (
          <Card key={r.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="font-semibold text-ink">{r.name}{r.company && <span className="font-normal text-muted"> · {r.company}</span>}</p>
                  {r.status === 'new'
                    ? <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: '#c2410c', color: '#fff' }}>{lang === 'tr' ? s.tr : s.en}</span>
                    : <Badge tone={s.tone}>{lang === 'tr' ? s.tr : s.en}</Badge>}
                </div>
                <p className="mt-0.5 text-xs text-muted">{new Date(r.created_at).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB')} · {r.site}{r.source ? ` · ${r.source}` : ''}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {r.company_id ? <Link href={`/musteriler/${r.company_id}`} className={`${iconButton} text-green-700`} title={tx('Müşteri kartını aç', 'Open customer')} aria-label={tx('Müşteri kartını aç', 'Open customer')}><Building2 size={15} /></Link>
                  : canFinance(role) && <button type="button" onClick={() => { setMessage(null); setConverting({ lead: r }) }} className={`${iconButton} text-muted hover:text-brand`} title={tx('Müşteri olarak ekle', 'Add as customer')} aria-label={tx('Müşteri olarak ekle', 'Add as customer')}><UserPlus size={15} /></button>}
                {role && role !== 'reklamci' && <button type="button" onClick={() => { setMessage(null); setEditing(r) }} className={`${iconButton} text-muted hover:text-brand`} title={tx('Düzenle', 'Edit')} aria-label={tx('Düzenle', 'Edit')}><Pencil size={15} /></button>}
                {role === 'admin' && <button type="button" onClick={() => remove(r)} className={`${iconButton} text-muted hover:text-red-500`} title={tx('Sil', 'Delete')} aria-label={tx('Sil', 'Delete')}><Trash2 size={15} /></button>}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {r.services.map(v => <Badge key={v} tone="brand">{LEAD_SERVICE[v] ?? v}</Badge>)}
              {LEAD_DETAIL_KEYS.map(k => {
                const value = r[k]
                return value && <Badge key={k}>{tx(...LEAD_DETAILS[k].label)}: {LEAD_DETAILS[k].options[value] ? tx(...LEAD_DETAILS[k].options[value]) : value}</Badge>
              })}
            </div>
            {r.message && <p className="mt-3 whitespace-pre-wrap text-sm text-ink">{r.message}</p>}
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <a className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5" href={`tel:${r.phone}`}><Phone size={14} />{r.phone}</a>
              <a className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5" href={`https://wa.me/${wa}`} target="_blank" rel="noopener"><MessageCircle size={14} />WhatsApp</a>
              {r.email && <a className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5" {...mailLink(r.email)}><Mail size={14} />{r.email}</a>}
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <select className={field} value={r.status} onChange={e => update(r.id, { status: e.target.value })} aria-label={tx('Durum', 'Status')}>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{lang === 'tr' ? v.tr : v.en}</option>)}
              </select>
              <input key={r.notes ?? ''} className={`${field} w-full min-w-0`} defaultValue={r.notes ?? ''} placeholder={tx('Not ekle', 'Add a note')}
                onBlur={e => e.target.value !== (r.notes ?? '') && update(r.id, { notes: e.target.value || null })} aria-label={tx('Not', 'Note')} />
            </div>
          </Card>
        )
      })}
    </div>
  </>
}
