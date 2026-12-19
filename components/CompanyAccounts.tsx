'use client'

import { useEffect, useMemo, useState } from 'react'
import { Landmark, Pencil, Plus } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useLang } from '@/lib/i18n'
import { TINT } from '@/lib/format'
import { AccordionCard, Button, Notice, field } from '@/components/ui'

// Which of our accounts a customer pays into: one default, and optionally one per currency
// (e.g. USD → Terapi-Dubai, TRY → INGBank, EUR → Terapi-Ankara cash).

export type PayAccount = {
  account_id: number; name: string; kind: string; currency: string | null; main_currency: string
  holder: string | null; bank_name: string | null; iban: string | null; swift: string | null; entity: string
  bank_address: string | null; transfer_method: string | null
}

const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP', 'AED']

export function CompanyAccounts({ companyId, canEdit }: { companyId: number; canEdit: boolean }) {
  const supabase = useMemo(() => createClient(), [])
  const { tx } = useLang()
  const [rows, setRows] = useState<PayAccount[] | null>(null)
  const [accounts, setAccounts] = useState<{ id: number; name: string; currency: string }[]>([])
  const [edit, setEdit] = useState<{ currency: string; account: string }[] | null>(null)
  const [reload, setReload] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    supabase.rpc('company_pay_accounts', { p_company: companyId }).then(({ data }) => { if (live) setRows((data as PayAccount[]) ?? []) })
    return () => { live = false }
  }, [supabase, companyId, reload])

  function startEdit() {
    setError('')
    if (!accounts.length) supabase.from('accounts').select('id, name, currency').eq('active', true).order('sort_order').then(({ data }) => setAccounts(data ?? []))
    setEdit(rows?.length ? rows.map(r => ({ currency: r.currency ?? '', account: String(r.account_id) })) : [{ currency: '', account: '' }])
  }

  async function save() {
    if (!edit) return
    const list = edit.filter(r => r.account)
    if (new Set(list.map(r => r.currency)).size !== list.length) return setError(tx('Her para birimi için tek hesap seçilebilir.', 'One account per currency.'))
    if (new Set(list.map(r => r.account)).size !== list.length) return setError(tx('Aynı hesap iki kez seçilmiş.', 'The same account is chosen twice.'))
    setSaving(true); setError('')
    const del = await supabase.from('company_accounts').delete().eq('company_id', companyId)
    if (del.error) { setSaving(false); return setError(del.error.message) }
    if (list.length) {
      const { error } = await supabase.from('company_accounts').insert(list.map(r => ({ company_id: companyId, account_id: Number(r.account), currency: r.currency || null })))
      if (error) { setSaving(false); return setError(error.message) }
    }
    setSaving(false); setEdit(null); setReload(r => r + 1)
  }

  return (
    <AccordionCard title={tx('Ödeme hesapları', 'Pay-in accounts')} count={rows?.length ?? null} icon={<Landmark size={16} color="var(--brand)" />} tint={TINT.accounts}
      action={canEdit && !edit && <button onClick={startEdit} className="flex items-center gap-1 text-xs text-brand hover:underline">
        {rows?.length ? <><Pencil size={12} /> {tx('Düzenle', 'Edit')}</> : <><Plus size={13} /> {tx('Hesap ata', 'Assign')}</>}</button>}>
      {!edit ? (
        <div className="divide-y divide-line text-sm">
          {rows === null ? <p className="px-4 py-2.5 text-xs text-muted">…</p>
            : rows.length === 0 ? <p className="px-4 py-2.5 text-xs text-muted">{tx('Hesap atanmadı. Bakiye Kartı’nda şirketin genel banka bilgisi görünür.', 'No account assigned. The balance statement shows the company’s general bank details.')}</p>
            : rows.map(r => (
              <div key={r.account_id} className="px-4 py-2.5">
                <p className="font-semibold flex items-center gap-2">{r.name}
                  <span className="ml-auto text-[11px] font-semibold px-2 py-0.5 rounded-full bg-bg">{r.currency ?? tx('Varsayılan', 'Default')}</span></p>
                {(r.bank_name || r.holder) && <p className="text-xs text-muted">{[r.bank_name, r.holder].filter(Boolean).join(' · ')}</p>}
                {r.iban && <p className="text-xs tabular">{r.iban}</p>}
                {r.bank_address && <p className="text-xs text-gray-600">{tx('Banka adresi', 'Bank address')} · {r.bank_address}</p>}
                {r.transfer_method && <p className="text-xs text-gray-600">{tx('Gönderim yöntemi', 'Transfer method')} · {r.transfer_method}</p>}
              </div>
            ))}
        </div>
      ) : (
        <div className="p-4 space-y-2">
          {edit.map((r, i) => (
            <div key={i} className="flex gap-2 items-center">
              <select value={r.currency} onChange={e => setEdit(l => l!.map((x, j) => j === i ? { ...x, currency: e.target.value } : x))} className={`${field} w-32`}>
                <option value="">{tx('Varsayılan', 'Default')}</option>
                {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={r.account} onChange={e => setEdit(l => l!.map((x, j) => j === i ? { ...x, account: e.target.value } : x))} className={`${field} flex-1 min-w-0`}>
                <option value="">{tx('Hesap seçin', 'Choose account')}</option>
                {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <button onClick={() => setEdit(l => l!.filter((_, j) => j !== i))} className="text-xs text-red-500 hover:underline">{tx('Kaldır', 'Remove')}</button>
            </div>
          ))}
          <button onClick={() => setEdit(l => [...l!, { currency: CURRENCIES.find(c => !l!.some(x => x.currency === c)) ?? '', account: '' }])}
            className="text-xs text-brand hover:underline">+ {tx('Para birimi için hesap ekle', 'Add an account for a currency')}</button>
          <p className="text-[11px] text-muted">{tx('“Varsayılan” kendi satırı olmayan tüm para birimleri için kullanılır. Gelecek tahsilatlar bu hesaplara yazılır.',
            '“Default” is used for every currency without its own row. Expected payments are counted on these accounts.')}</p>
          {error && <Notice tone="red">{error}</Notice>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEdit(null)} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
            <Button onClick={save} disabled={saving}>{saving ? '…' : tx('Kaydet', 'Save')}</Button>
          </div>
        </div>
      )}
    </AccordionCard>
  )
}
