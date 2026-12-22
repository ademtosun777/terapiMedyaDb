'use client'

import { useMemo, useState } from 'react'
import { Inbox } from 'lucide-react'
import { Button, Modal, Notice, field } from '@/components/ui'
import { TINT } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { LEAD_DETAILS, LEAD_DETAIL_KEYS, LEAD_SERVICE, type Lead } from '@/lib/leads'
import { createClient } from '@/lib/supabase/client'

type TextKey = 'name' | 'company' | 'phone' | 'email' | 'sector' | 'budget' | 'timing' | 'pages' | 'languages' | 'message' | 'notes'
const KEYS: TextKey[] = ['name', 'company', 'phone', 'email', 'sector', 'budget', 'timing', 'pages', 'languages', 'message', 'notes']

/** Web talebini düzenle. */
export function LeadForm({ lead, onClose, onSaved }: { lead: Lead; onClose: () => void; onSaved: (lead: Lead) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const { tx } = useLang()
  const [values, setValues] = useState(() => Object.fromEntries(KEYS.map(k => [k, lead[k] ?? ''])) as Record<TextKey, string>)
  const [services, setServices] = useState(lead.services)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    const name = values.name.trim()
    const phone = values.phone.trim()
    if (!name || !phone) return setError(tx('Ad ve telefon boş olamaz.', 'Name and phone are required.'))
    setSaving(true); setError('')
    const patch = {
      ...Object.fromEntries(KEYS.map(k => [k, values[k].trim() || null])) as Record<TextKey, string | null>,
      name, phone, services,
    }
    const { data, error } = await supabase.from('web_leads').update(patch).eq('id', lead.id).select('*').maybeSingle()
    setSaving(false)
    if (error || !data) return setError(error?.message ?? tx('Talep güncellenemedi.', 'The lead could not be updated.'))
    onSaved(data as Lead)
  }

  const label = 'text-xs font-semibold block'
  const text = (key: TextKey, tr: string, en: string, type = 'text') => (
    <label className={label}>{tx(tr, en)}
      <input type={type} value={values[key]} onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} className={`${field} w-full mt-1`} />
    </label>
  )
  const area = (key: TextKey, tr: string, en: string, rows: number) => (
    <label className={label}>{tx(tr, en)}
      <textarea rows={rows} value={values[key]} onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} className={`${field} w-full mt-1`} />
    </label>
  )
  return (
    <Modal title={tx('Talebi düzenle', 'Edit lead')} icon={<Inbox size={16} color="var(--brand)" />} tint={TINT.customers} onClose={() => { if (!saving) onClose() }}
      footer={<div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>
      </div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {text('name', 'Ad soyad *', 'Full name *')}
        {text('company', 'Firma', 'Company')}
        {text('phone', 'Telefon *', 'Phone *', 'tel')}
        {text('email', 'E-posta', 'E-mail', 'email')}
      </div>
      <fieldset>
        <legend className="text-xs font-semibold">{tx('İstenen hizmetler', 'Requested services')}</legend>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {[...new Set([...Object.keys(LEAD_SERVICE), ...lead.services])].map(key => (
            <label key={key} className="flex items-center gap-2">
              <input type="checkbox" checked={services.includes(key)}
                onChange={e => setServices(s => e.target.checked ? [...s, key] : s.filter(x => x !== key))} />
              {LEAD_SERVICE[key] ?? key}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        {LEAD_DETAIL_KEYS.map(key => (
          <label key={key} className={label}>{tx(...LEAD_DETAILS[key].label)}
            <select value={values[key]} onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} className={`${field} w-full mt-1`}>
              <option value="">—</option>
              {Object.entries(LEAD_DETAILS[key].options).map(([code, name]) => <option key={code} value={code}>{tx(...name)}</option>)}
              {lead[key] && !LEAD_DETAILS[key].options[lead[key]] && <option value={lead[key]}>{lead[key]}</option>}
            </select>
          </label>
        ))}
      </div>
      {area('message', 'Mesaj', 'Message', 4)}
      {area('notes', 'Not', 'Note', 2)}
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}
