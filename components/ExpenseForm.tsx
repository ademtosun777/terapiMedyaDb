'use client'

import { DateInput } from '@/components/DateInput'

import { useEffect, useMemo, useState } from 'react'
import { TrendingDown, X, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useMe } from '@/lib/me'
import { useLang } from '@/lib/i18n'
import { TINT, money, num, parseAmount } from '@/lib/format'
import { Button, Notice, field } from '@/components/ui'

/** An expense as the list returns it (expenses_search). */
export type ExpenseRow = {
  id: number; expense_date: string; type_id: number; type: string; category_id: number; category: string
  account_id: number | null; account: string | null; entity_id: number; entity: string; currency: string
  fx_rate: number; amount: number; amount_try: number; team_member_id: number | null; team_member: string | null
  notes: string | null; is_legacy: boolean; legacy_id?: number
}

type Lookup = { id: number; name: string; parent_id: number | null; type: string }
type Account = { id: number; name: string; currency: string; entity_id: number }

const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP', 'AED']
const today = () => new Date().toLocaleDateString('sv-SE')

export function ExpenseForm({ expense, onClose, onSaved }: {
  expense?: ExpenseRow | null
  onClose: () => void
  onSaved: (text: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const { tx, tn } = useLang()
  const editing = !!expense

  const [lookups, setLookups] = useState<Lookup[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [members, setMembers] = useState<{ id: number; name: string }[]>([])
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])

  const [date, setDate] = useState(expense?.expense_date ?? today())
  const [typeId, setTypeId] = useState<number | null>(expense?.type_id ?? null)
  const [categoryId, setCategoryId] = useState<number | null>(expense?.category_id ?? null)
  const [accountId, setAccountId] = useState<number | null>(expense?.account_id ?? null)
  const [currency, setCurrency] = useState(expense?.currency ?? 'TRY')
  const [amount, setAmount] = useState(expense ? num(expense.amount) : '')
  const [member, setMember] = useState<number | null>(expense?.team_member_id ?? null)
  const [notes, setNotes] = useState(expense?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('lookups').select('id, name, parent_id, type').in('type', ['expense_type', 'expense_category'])
      .eq('active', true).order('sort_order').order('name').then(({ data }) => setLookups(data ?? []))
    supabase.from('accounts').select('id, name, currency, entity_id').eq('active', true).order('id').then(({ data }) => setAccounts(data ?? []))
    supabase.from('entities').select('id, name').then(({ data }) => setEntities(data ?? []))
    supabase.from('team_members').select('id, name:full_name').eq('active', true).order('full_name').then(({ data }) => setMembers(data ?? []))
  }, [supabase])

  const types = lookups.filter(l => l.type === 'expense_type')
  const categories = lookups.filter(l => l.type === 'expense_category' && l.parent_id === typeId)
  const account = accounts.find(a => a.id === accountId)

  const value = parseAmount(amount)
  const label = 'text-xs font-semibold'
  const input = `${field} w-full mt-1`

  async function save() {
    setError('')
    if (!categoryId) return setError(tx('Gider türü ve kalemini seçin.', 'Choose the expense type and item.'))
    if (!accountId && !expense?.is_legacy) return setError(tx('Hesap seçin.', 'Choose an account.'))
    if (value === null || Number.isNaN(value) || value <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    const row = {
      expense_date: date, category_id: categoryId, account_id: accountId, currency, amount: value,
      team_member_id: member, notes: notes.trim() || null,
    }
    setSaving(true)
    const { error } = editing
      ? await supabase.from('expenses').update(row).eq('id', expense!.id)
      : await supabase.from('expenses').insert(row)
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(editing ? tx('Gider güncellendi.', 'Expense updated.') : tx('Gider eklendi.', 'Expense added.'))
  }

  async function remove() {
    setSaving(true)
    const { error } = await supabase.from('expenses').delete().eq('id', expense!.id)
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(tx('Gider silindi.', 'Expense deleted.'))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 overflow-y-auto" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-white rounded-2xl border border-line w-full max-w-2xl my-8 shadow-lg">
        <div className="flex items-center gap-2 px-4 py-3 rounded-t-2xl border-b border-line" style={{ background: TINT.expenses }}>
          <TrendingDown size={16} color="var(--brand)" />
          <p className="text-sm font-semibold flex-1">{editing ? tx('Gideri düzenle', 'Edit expense') : tx('Gider ekle', 'Add expense')}</p>
          <button onClick={onClose} aria-label={tx('Kapat', 'Close')} className="p-1 rounded-lg hover:bg-white/60"><X size={16} /></button>
        </div>

        <div className="p-4 space-y-4">
          {expense?.is_legacy && <Notice>{tx('Bu kayıt Google Sheets’ten geldi; hesabı boş olabilir.', 'This record came from Google Sheets; its account may be empty.')}</Notice>}

          <div className="grid sm:grid-cols-3 gap-3">
            <label className={label}>{tx('Tarih', 'Date')} *
              <DateInput value={date} onChange={e => setDate(e.target.value)} className={input} />
            </label>
            <label className={label}>{tx('Gider türü', 'Expense type')} *
              <select value={typeId ?? ''} onChange={e => { setTypeId(e.target.value ? Number(e.target.value) : null); setCategoryId(null) }} className={input}>
                <option value="">{tx('Seçin', 'Choose')}</option>
                {types.map(t => <option key={t.id} value={t.id}>{tn(t.name)}</option>)}
              </select>
            </label>
            <label className={label}>{tx('Gider kalemi', 'Expense item')} *
              <select value={categoryId ?? ''} onChange={e => setCategoryId(e.target.value ? Number(e.target.value) : null)} className={input} disabled={!typeId}>
                <option value="">{tx('Seçin', 'Choose')}</option>
                {categories.map(c => <option key={c.id} value={c.id}>{tn(c.name)}</option>)}
              </select>
            </label>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <label className={label}>{tx('Hesap', 'Account')} {!expense?.is_legacy && '*'}
              <select value={accountId ?? ''} onChange={e => {
                const id = e.target.value ? Number(e.target.value) : null
                setAccountId(id)
                const a = accounts.find(x => x.id === id)
                if (a && !editing) setCurrency(a.currency)
              }} className={input}>
                <option value="">{tx('Seçin', 'Choose')}</option>
                {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            <label className={label}>{tx('Para birimi', 'Currency')}
              <select value={currency} onChange={e => setCurrency(e.target.value)} className={input}>
                {CURRENCIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label className={label}>{tx('Tutar', 'Amount')} *
              <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
            </label>
          </div>
          {account && <p className="text-[11px] text-muted -mt-2">{tx('Şirket hesaptan gelir', 'Company comes from the account')}: <b>{entities.find(e => e.id === account.entity_id)?.name}</b></p>}

          <div className="grid sm:grid-cols-2 gap-3">
            <label className={label}>{tx('Ekip üyesi (maaş vb.)', 'Team member (salary etc.)')}
              <select value={member ?? ''} onChange={e => setMember(e.target.value ? Number(e.target.value) : null)} className={input}>
                <option value="">—</option>
                {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
            <label className={label}>{tx('Not', 'Note')}
              <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={tx('ör. fatura no, açıklama', 'e.g. invoice no, description')} className={input} />
            </label>
          </div>

          {value !== null && !Number.isNaN(value) && value > 0 && (
            <div className="flex justify-end text-sm rounded-xl px-4 py-3 bg-bg">
              {tx('Tutar', 'Amount')}: <b className="tabular ml-1 text-brand">{money(value, currency)}</b>
              {currency !== 'TRY' && <span className="text-xs text-muted ml-2 self-center">{tx('(TL karşılığı o günün kuruyla hesaplanır)', '(TRY value uses the day’s rate)')}</span>}
            </div>
          )}

          {error && <Notice tone="red">{error}</Notice>}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-line">
          {editing && me?.role === 'admin' && (confirmDelete ? (
            <>
              <span className="text-sm text-red-500">{tx('Silinsin mi? Geri alınamaz.', 'Delete? This cannot be undone.')}</span>
              <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={saving}>{tx('Hayır', 'No')}</Button>
              <Button variant="danger" onClick={remove} disabled={saving}>{tx('Evet, sil', 'Yes, delete')}</Button>
            </>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className="flex items-center gap-1.5 text-sm text-red-500 hover:underline">
              <Trash2 size={14} /> {tx('Sil', 'Delete')}
            </button>
          ))}
          <div className="ml-auto flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
            <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button>
          </div>
        </div>
      </div>
    </div>
  )
}
