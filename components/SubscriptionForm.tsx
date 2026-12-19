'use client'

import { DateInput } from '@/components/DateInput'

import { useEffect, useMemo, useState } from 'react'
import { Repeat } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useLang, fmtDate } from '@/lib/i18n'
import { TINT, invoiceLabel, money, num, parseAmount } from '@/lib/format'
import { Button, Modal, Notice, field } from '@/components/ui'

export type SubscriptionRow = {
  id: number; service_id: number; service: string; kind: 'fixed' | 'ads'; currency: string; entity_id: number
  unit_price: number | null; ads_pricing: 'commission' | 'fixed_fee' | null; ratio: number | null; min_fee: number | null
  invoice_type: string; cost: number; responsible_id: number | null; start_date: string; end_date: string | null
  status: 'active' | 'paused' | 'ended'; notes: string | null; last_billed: string | null
}

type Service = { id: number; name: string; kind: 'fixed' | 'ads' }
const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP', 'AED']
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('sv-SE') }
const monthEnd = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).toLocaleDateString('sv-SE') }

/** Abonelik ekle / düzenle, plus durdur / devam ettir / bitir for an existing one. */
export function SubscriptionForm({ companyId, sub, adsOnly, defaultStart, onClose, onSaved }: {
  companyId: number; sub?: SubscriptionRow | null; onClose: () => void; onSaved: (text: string) => void
  adsOnly?: boolean; defaultStart?: string
}) {
  const supabase = useMemo(() => createClient(), [])
  const { lang, tx, tn } = useLang()
  const editing = !!sub
  const billed = !!sub?.last_billed

  const [services, setServices] = useState<Service[]>([])
  const [members, setMembers] = useState<{ id: number; name: string }[]>([])
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])

  const [service, setService] = useState<number | null>(sub?.service_id ?? null)
  const [start, setStart] = useState(sub?.start_date ?? defaultStart ?? monthStart())
  const [currency, setCurrency] = useState(sub?.currency ?? 'TRY')
  const [entity, setEntity] = useState(sub?.entity_id ?? 1)
  const [invoiceType, setInvoiceType] = useState(sub?.invoice_type ?? 'faturali')
  const [price, setPrice] = useState(sub?.unit_price != null ? num(sub.unit_price) : '')
  const [pricing, setPricing] = useState<'commission' | 'fixed_fee'>(sub?.ads_pricing ?? 'commission')
  const [ratio, setRatio] = useState(sub?.ratio != null ? num(Number(sub.ratio) * 100).replace(/,00$/, '') : '10')
  const [minFee, setMinFee] = useState(sub?.min_fee != null ? num(sub.min_fee) : '')
  const [cost, setCost] = useState(sub && Number(sub.cost) ? num(sub.cost) : '')
  const [responsible, setResponsible] = useState<number | null>(sub?.responsible_id ?? null)
  const [notes, setNotes] = useState(sub?.notes ?? '')
  const [endDate, setEndDate] = useState(sub?.end_date ?? monthEnd())
  const [ending, setEnding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const serviceQuery = supabase.from('services').select('id, name, kind').eq('active', true).order('name')
    if (adsOnly) serviceQuery.eq('kind', 'ads')
    serviceQuery.then(({ data }) => setServices((data as Service[]) ?? []))
    supabase.from('team_members').select('id, name:full_name').eq('active', true).order('full_name').then(({ data }) => setMembers(data ?? []))
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
  }, [supabase, adsOnly])

  const kind = services.find(s => s.id === service)?.kind ?? sub?.kind
  const ads = kind === 'ads'
  const type = ads && invoiceType === 'faturali' ? 'tevkifatli' : invoiceType
  const label = 'text-xs font-semibold block'
  const input = `${field} w-full mt-1`

  async function write(patch: Record<string, unknown>, text: string) {
    setSaving(true); setError('')
    const res = editing
      ? await supabase.from('subscriptions').update(patch).eq('id', sub!.id)
      : await supabase.from('subscriptions').insert({ company_id: companyId, ...patch })
    setSaving(false)
    if (res.error) return setError(res.error.message)
    onSaved(text)
  }

  function save() {
    if (!service) return setError(tx('Hizmet seçin.', 'Choose a service.'))
    const p = parseAmount(price), r = parseAmount(ratio), m = parseAmount(minFee), c = parseAmount(cost)
    const bad = (v: number | null) => v !== null && (Number.isNaN(v) || v < 0)
    if (bad(p) || bad(m) || bad(c) || bad(r)) return setError(tx('Tutarlardan biri geçerli değil.', 'One of the amounts is not valid.'))
    const row: Record<string, unknown> = {
      service_id: service, start_date: start, currency, entity_id: entity, invoice_type: type,
      cost: c ?? 0, responsible_id: responsible, notes: notes.trim() || null,
    }
    if (ads) {
      row.ads_pricing = pricing
      row.ratio = pricing === 'commission' ? (r ?? 0) / 100 : null
      row.min_fee = pricing === 'commission' ? m : null
      row.unit_price = pricing === 'fixed_fee' ? p : null
    } else {
      row.unit_price = p
    }
    if (!editing) row.status = 'active'
    write(row, editing ? tx('Abonelik güncellendi.', 'Subscription updated.') : tx('Abonelik eklendi.', 'Subscription added.'))
  }

  return (
    <Modal wide title={editing ? `${tx('Abonelik', 'Subscription')} · ${sub!.service}` : tx('Abonelik ekle', 'Add subscription')}
      icon={<Repeat size={16} color="var(--brand)" />} tint={TINT.ads} onClose={onClose}
      footer={<>
        {editing && sub!.status !== 'ended' && !ending && (
          <>
            {sub!.status === 'active'
              ? <Button variant="ghost" disabled={saving} onClick={() => write({ status: 'paused' }, tx('Abonelik durduruldu. Aylık borçlandırmaya gelmez.', 'Subscription paused. It is left out of monthly billing.'))}>{tx('Durdur', 'Pause')}</Button>
              : <Button variant="ghost" disabled={saving} onClick={() => write({ status: 'active' }, tx('Abonelik yeniden aktif.', 'Subscription active again.'))}>{tx('Devam ettir', 'Resume')}</Button>}
            <Button variant="ghost" disabled={saving} onClick={() => setEnding(true)}>{tx('Bitir', 'End')}</Button>
          </>
        )}
        {editing && sub!.status === 'ended' && (
          <Button variant="ghost" disabled={saving} onClick={() => write({ status: 'active', end_date: null }, tx('Abonelik yeniden açıldı.', 'Subscription reopened.'))}>{tx('Yeniden aç', 'Reopen')}</Button>
        )}
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
          {!ending && <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>}
        </div>
      </>}>
      {ending && (
        <div className="rounded-xl p-3 space-y-2" style={{ background: 'color-mix(in srgb, #FEF2F2 var(--tm), transparent)', border: '1px solid #FECACA' }}>
          <p className="text-sm">{tx('Abonelik hangi tarihte bitsin? O ay hâlâ borçlandırılır, sonraki aylar borçlandırılmaz.',
            'On which date does the subscription end? That month is still billed, later months are not.')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <DateInput value={endDate} min={start} onChange={e => setEndDate(e.target.value)} className={field} />
            <Button variant="danger" disabled={saving || !endDate}
              onClick={() => write({ status: 'ended', end_date: endDate }, tx(`Abonelik ${fmtDate(endDate, lang)} itibarıyla bitti.`, `Subscription ended on ${fmtDate(endDate, lang)}.`))}>
              {tx('Aboneliği bitir', 'End subscription')}</Button>
            <Button variant="ghost" onClick={() => setEnding(false)}>{tx('Vazgeç', 'Cancel')}</Button>
          </div>
        </div>
      )}
      {editing && (
        <p className="text-xs text-muted">
          {sub!.status === 'active' ? tx('Durum: aktif', 'Status: active') : sub!.status === 'paused' ? tx('Durum: durduruldu', 'Status: paused') : tx(`Durum: bitti (${fmtDate(sub!.end_date, lang)})`, `Status: ended (${fmtDate(sub!.end_date, lang)})`)}
          {sub!.last_billed && ` · ${tx('son borçlandırma', 'last billed')} ${fmtDate(sub!.last_billed, lang).slice(3)}`}
        </p>
      )}

      <div className="grid sm:grid-cols-3 gap-3">
        <label className={`${label} sm:col-span-2`}>{tx('Hizmet', 'Service')} *
          <select value={service ?? ''} disabled={billed} onChange={e => setService(e.target.value ? Number(e.target.value) : null)} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>
            {services.map(s => <option key={s.id} value={s.id}>{tn(s.name)}</option>)}
          </select>
          {billed && <span className="text-[11px] font-normal text-muted">{tx('Borçlandırılmış abonelikte hizmet değişmez; bitirip yenisini açın.', 'A billed subscription keeps its service; end it and open a new one.')}</span>}
        </label>
        <label className={label}>{tx('Başlangıç', 'Start date')} *
          <DateInput value={start} onChange={e => setStart(e.target.value)} className={input} />
        </label>
      </div>

      {ads ? (
        <div className="rounded-xl bg-bg p-3 space-y-3">
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={pricing === 'commission'} onChange={() => setPricing('commission')} /> {tx('Harcama üzerinden komisyon', 'Commission on spend')}</label>
            <label className="flex items-center gap-2"><input type="radio" checked={pricing === 'fixed_fee'} onChange={() => setPricing('fixed_fee')} /> {tx('Sabit aylık ücret', 'Fixed monthly fee')}</label>
          </div>
          {pricing === 'commission' ? (
            <div className="grid sm:grid-cols-2 gap-3">
              <label className={label}>{tx('Komisyon oranı (%)', 'Commission rate (%)')}
                <input inputMode="decimal" value={ratio} onChange={e => setRatio(e.target.value)} className={`${input} text-right tabular`} />
              </label>
              <label className={label}>{tx('En az ücret (alt sınır)', 'Minimum fee')}
                <input inputMode="decimal" value={minFee} onChange={e => setMinFee(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
              </label>
              <p className="sm:col-span-2 text-[11px] text-muted">{tx('Ücret = harcama × oran, ama en az alt sınır kadar. Harcama 0 ise ücret 0. %0 = ücretsiz.', 'Fee = spend × rate, but at least the minimum. No spend means no fee. 0% = free.')}</p>
            </div>
          ) : (
            <label className={`${label} max-w-xs`}>{tx('Aylık ücret', 'Monthly fee')}
              <input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
            </label>
          )}
          {editing && <p className="text-[11px] text-muted">{tx('Fiyat değişince henüz borçlandırılmamış harcamaların ücreti yeniden hesaplanır.', 'When pricing changes, fees of spends not billed yet are recalculated.')}</p>}
        </div>
      ) : (
        <label className={`${label} max-w-xs`}>{tx('Aylık ücret (KDV hariç)', 'Monthly price (excl. VAT)')} *
          <input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
        </label>
      )}

      <div className="grid sm:grid-cols-4 gap-3">
        <label className={label}>{tx('Para birimi', 'Currency')}
          <select value={currency} onChange={e => setCurrency(e.target.value)} className={input}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>
        </label>
        <label className={label}>{tx('Fatura tipi', 'Invoice type')}
          <select value={type} onChange={e => setInvoiceType(e.target.value)} className={input}>
            {['faturali', 'tevkifatli', 'ihracat', 'faturasiz'].filter(t => !(ads && t === 'faturali')).map(t => <option key={t} value={t}>{invoiceLabel(t, lang)}</option>)}
          </select>
        </label>
        <label className={label}>{tx('Şirket', 'Company')}
          <select value={entity} onChange={e => setEntity(Number(e.target.value))} className={input}>{entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        </label>
        <label className={label}>{tx('Aylık dış maliyet', 'Monthly outsourcing cost')}
          <input inputMode="decimal" value={cost} onChange={e => setCost(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
        </label>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className={label}>{ads ? tx('Reklam Yöneticisi', 'Ad manager') : tx('Sorumlu', 'Responsible')}
          <select value={responsible ?? ''} onChange={e => setResponsible(e.target.value ? Number(e.target.value) : null)} className={input}>
            <option value="">—</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <label className={label}>{tx('Not', 'Note')}
          <input value={notes} onChange={e => setNotes(e.target.value)} className={input} />
        </label>
      </div>
      {!ads && parseAmount(price) ? (
        <p className="text-xs text-muted text-right">{tx('Her ay', 'Every month')}: <b className="text-ink">{money(parseAmount(price), currency)}</b> + {tx('KDV', 'VAT')}</p>
      ) : null}
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}
