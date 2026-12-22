'use client'

import { useEffect, useMemo, useState } from 'react'
import { Mail, MessageCircle, Phone, Search, Trash2 } from 'lucide-react'
import { useMe } from '@/lib/me'
import { Badge, Card, Empty, Notice, PageHeader, field } from '@/components/ui'
import { useLang } from '@/lib/i18n'
import { mailLink } from '@/lib/mail'
import { createClient } from '@/lib/supabase/client'

// Web sitelerinden (terapimedya.com, terapimedia.com) gelen teklif talepleri.
type Lead = {
  id: number; created_at: string; site: string; lang: string | null; services: string[]
  pages: string | null; languages: string | null; sector: string | null; budget: string | null; timing: string | null
  name: string; phone: string; email: string | null; company: string | null; message: string | null
  page: string | null; source: string | null; utm: Record<string, string>; status: string; notes: string | null
}

const STATUS: Record<string, { tr: string; en: string; tone: 'brand' | 'blue' | 'amber' | 'green' | 'red' | 'gray' }> = {
  new: { tr: 'Yeni', en: 'New', tone: 'brand' },
  contacted: { tr: 'Görüşüldü', en: 'Contacted', tone: 'blue' },
  proposal: { tr: 'Teklif verildi', en: 'Proposal sent', tone: 'amber' },
  won: { tr: 'Kazanıldı', en: 'Won', tone: 'green' },
  lost: { tr: 'Kaybedildi', en: 'Lost', tone: 'gray' },
  spam: { tr: 'Spam', en: 'Spam', tone: 'red' },
}

const SERVICE: Record<string, string> = {
  '360': '360° Dijital Pazarlama', web: 'Web sitesi', seo: 'SEO', geo: 'GEO', ads: 'Reklam',
  social: 'Sosyal medya', video: 'Video / Foto', identity: 'Kurumsal kimlik', other: 'Emin değil',
}

export default function LeadsPage() {
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx } = useLang()
  const { me } = useMe()
  const role = me?.role
  const [rows, setRows] = useState<Lead[] | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')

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
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-ink">{r.name}{r.company && <span className="font-normal text-muted"> · {r.company}</span>}</p>
                <p className="mt-0.5 text-xs text-muted">{new Date(r.created_at).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB')} · {r.site}{r.source ? ` · ${r.source}` : ''}</p>
              </div>
              <Badge tone={s.tone}>{lang === 'tr' ? s.tr : s.en}</Badge>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {r.services.map(v => <Badge key={v} tone="brand">{SERVICE[v] ?? v}</Badge>)}
              {[r.sector, r.budget, r.timing, r.pages, r.languages].filter(Boolean).map(v => <Badge key={v}>{v}</Badge>)}
            </div>
            {r.message && <p className="mt-3 whitespace-pre-wrap text-sm text-ink">{r.message}</p>}
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <a className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5" href={`tel:${r.phone}`}><Phone size={14} />{r.phone}</a>
              <a className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5" href={`https://wa.me/${wa}`} target="_blank" rel="noopener"><MessageCircle size={14} />WhatsApp</a>
              {r.email && <a className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5" {...mailLink(r.email)}><Mail size={14} />{r.email}</a>}
              {role === 'admin' && <button type="button" onClick={() => remove(r)} className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-red-500" aria-label={tx('Talebi sil', 'Delete lead')}><Trash2 size={14} />{tx('Sil', 'Delete')}</button>}
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-[12rem_1fr]">
              <select className={field} value={r.status} onChange={e => update(r.id, { status: e.target.value })} aria-label={tx('Durum', 'Status')}>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{lang === 'tr' ? v.tr : v.en}</option>)}
              </select>
              <input className={field} defaultValue={r.notes ?? ''} placeholder={tx('Not ekle', 'Add a note')}
                onBlur={e => e.target.value !== (r.notes ?? '') && update(r.id, { notes: e.target.value || null })} aria-label={tx('Not', 'Note')} />
            </div>
          </Card>
        )
      })}
    </div>
  </>
}
