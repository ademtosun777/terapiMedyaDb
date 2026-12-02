'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Landmark, Wallet, UserRound, Pencil, X, ArrowDownLeft, ArrowUpRight } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { TINT, money, num, parseAmount, periodOf, shiftPeriod } from '@/lib/format'
import { Badge, Button, Card, Empty, Notice, PageHeader, PeriodPicker, THead, field, th } from '@/components/ui'

type Account = {
  id: number; name: string; kind: 'cash' | 'bank' | 'personal'; currency: string; entity_id: number; entity: string
  active: boolean; group_name: string | null; opening_balance: number; opening_date: string | null; total_in: number; total_out: number
  balance: number; other_currency_count: number; last_movement: string | null
}
type Movement = {
  day: string; kind: 'payment' | 'expense' | 'transfer_in' | 'transfer_out'; ref_id: number
  description: string; notes: string | null; currency: string; amount_in: number; amount_out: number; balance: number | null
}
type Tx = (tr: string, en: string) => string

const ICON = { cash: Wallet, bank: Landmark, personal: UserRound }
const today = () => new Date().toLocaleDateString('sv-SE')

export default function AccountsPage() {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const { lang, tx } = useLang()

  const [accounts, setAccounts] = useState<Account[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [month, setMonth] = useState(periodOf())
  const [movements, setMovements] = useState<Movement[] | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const [transfer, setTransfer] = useState(false)
  const [opening, setOpening] = useState<Account | null>(null)

  useEffect(() => {
    supabase.rpc('account_balances').then(({ data, error }) => {
      if (error) return setError(error.message)
      const rows = data as Account[]
      setAccounts(rows)
      setSelected(s => s ?? rows[0]?.id ?? null)
    })
  }, [supabase, reload])

  useEffect(() => {
    if (!selected) return
    let live = true
    const to = new Date(shiftPeriod(month, 1)); to.setDate(to.getDate() - 1)
    supabase.rpc('account_statement', { p_account: selected, p_from: month, p_to: to.toLocaleDateString('sv-SE') })
      .then(({ data, error }) => {
        if (!live) return
        if (error) setError(error.message)
        else setMovements(data as Movement[])
      })
    return () => { live = false }
  }, [supabase, selected, month, reload])

  const acc = accounts.find(a => a.id === selected)
  const totals = accounts.filter(a => a.active).reduce<Record<string, number>>((t, a) => {
    t[a.currency] = (t[a.currency] ?? 0) + Number(a.balance); return t
  }, {})
  const kindLabel = (k: Account['kind']) => k === 'cash' ? tx('Kasa', 'Cash') : k === 'bank' ? tx('Banka', 'Bank') : tx('Şahsi', 'Personal')
  const moveLabel = (k: Movement['kind']) => ({
    payment: tx('Tahsilat', 'Payment in'), expense: tx('Gider', 'Expense'),
    transfer_in: tx('Virman (gelen)', 'Transfer in'), transfer_out: tx('Virman (giden)', 'Transfer out'),
  })[k]
  const done = (text: string) => { setTransfer(false); setOpening(null); setMessage(text); setMovements(null); setReload(r => r + 1) }
  const monthIn = (movements ?? []).filter(m => m.currency === acc?.currency).reduce((s, m) => s + Number(m.amount_in), 0)
  const monthOut = (movements ?? []).filter(m => m.currency === acc?.currency).reduce((s, m) => s + Number(m.amount_out), 0)

  return (
    <>
      <PageHeader title={tx('Kasa & Hesaplar', 'Cash & Accounts')}
        subtitle={tx('Bakiye = açılış bakiyesi + tahsilatlar − giderler ± virmanlar', 'Balance = opening balance + payments − expenses ± transfers')}>
        {finance && <Button onClick={() => { setMessage(''); setTransfer(true) }}>
          <span className="inline-flex items-center gap-1.5"><ArrowLeftRight size={15} /> {tx('Virman', 'Transfer')}</span></Button>}
      </PageHeader>

      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}
      {accounts.length > 0 && accounts.every(a => !a.opening_date) && (
        <div className="mb-3"><Notice>
          {tx('Hesapların açılış bakiyesi henüz girilmemiş. Eski Sheets kayıtlarında hesap bilgisi olmadığı için bakiyeler sıfırdan başlıyor. Her hesap için bugünkü gerçek bakiyeyi ve tarihini girin (kalem ikonu, sadece admin).',
            'No opening balances yet. The old Sheets records have no accounts, so balances start at zero. Enter each account’s real balance and its date (pencil icon, admin only).')}
        </Notice></div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-3 mb-3">
        {accounts.flatMap((a, i) => {
          // A group (e.g. Terapi Cash = Ankara + Antalya) gets a total card before its first account.
          const groupStart = a.group_name && accounts[i - 1]?.group_name !== a.group_name
          const members = groupStart ? accounts.filter(x => x.group_name === a.group_name && x.currency === a.currency) : []
          const groupCard = groupStart ? [(
            <div key={`g-${a.group_name}`} className="rounded-2xl p-3 border border-line" style={{ background: TINT.accounts }}>
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg flex items-center justify-center bg-white/70"><Wallet size={14} /></span>
                <span className="text-xs font-semibold truncate flex-1">{a.group_name}</span>
              </div>
              <p className="text-lg font-bold mt-2 tabular">{money(members.reduce((s, x) => s + Number(x.balance), 0), a.currency)}</p>
              <p className="text-[11px] text-muted">{tx('Toplam', 'Total')} · {members.map(x => x.name.replace(/^Terapi-/, '')).join(' + ')}</p>
            </div>
          )] : []
          const Icon = ICON[a.kind]
          const on = a.id === selected
          const card = (
            <button key={a.id} onClick={() => { if (a.id !== selected) { setMovements(null); setSelected(a.id) } }}
              className="text-left bg-white rounded-2xl p-3 border transition-all"
              style={{ borderColor: on ? '#E8673A' : '#ede9e3', boxShadow: on ? '0 0 0 1px #E8673A' : undefined, opacity: a.active ? 1 : 0.5 }}>
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: TINT.accounts }}><Icon size={14} /></span>
                <span className="text-xs font-semibold truncate flex-1">{a.name}</span>
              </div>
              <p className="text-lg font-bold mt-2 tabular" style={{ color: Number(a.balance) < 0 ? '#EF4444' : '#4A4A4A' }}>{money(a.balance, a.currency)}</p>
              <p className="text-[11px] text-muted">{kindLabel(a.kind)} · {a.entity === 'Terapi Media Global' ? 'Global' : 'TR'}
                {a.opening_date ? '' : <> · <span className="text-amber-600">{tx('açılış yok', 'no opening')}</span></>}</p>
            </button>
          )
          return [...groupCard, card]
        })}
      </div>
      {Object.keys(totals).length > 0 && (
        <p className="text-xs text-muted mb-4">{tx('Toplam', 'Total')}: {Object.entries(totals).map(([c, v]) => <b key={c} className="text-ink tabular mr-3">{money(v, c)}</b>)}</p>
      )}

      {acc && (
        <Card tint={TINT.accounts} icon={<Landmark size={16} color="#E8673A" />}
          title={<span>{acc.name} <span className="font-normal text-muted">· {acc.currency} · {acc.entity}</span></span>}
          action={<div className="flex items-center gap-2">
            {me?.role === 'admin' && (
              <button onClick={() => { setMessage(''); setOpening(acc) }} className="flex items-center gap-1 text-xs text-brand hover:underline">
                <Pencil size={13} /> {tx('Açılış bakiyesi', 'Opening balance')}
              </button>
            )}
            <PeriodPicker value={month} onChange={m => { setMovements(null); setMonth(m) }} />
          </div>}>
          <div className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-2.5 text-sm border-b border-line">
            <span>{tx('Açılış', 'Opening')}: <b className="tabular">{money(acc.opening_balance, acc.currency)}</b>
              <span className="text-xs text-muted"> {acc.opening_date ? fmtDate(acc.opening_date, lang) : tx('(girilmedi)', '(not set)')}</span></span>
            <span>{tx('Bu ay giren', 'In this month')}: <b className="tabular text-green-600">{money(monthIn, acc.currency)}</b></span>
            <span>{tx('Bu ay çıkan', 'Out this month')}: <b className="tabular text-red-500">{money(monthOut, acc.currency)}</b></span>
            <span className="ml-auto">{tx('Güncel bakiye', 'Current balance')}: <b className="tabular">{money(acc.balance, acc.currency)}</b></span>
          </div>
          {acc.other_currency_count > 0 && (
            <div className="px-4 pt-3"><Notice>{tx(`Bu hesapta ${acc.other_currency_count} kayıt hesabın para biriminden (${acc.currency}) farklı; bunlar bakiyeye katılmıyor.`,
              `${acc.other_currency_count} records on this account are not in ${acc.currency}; they are not counted in the balance.`)}</Notice></div>
          )}
          {movements === null ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : movements.length === 0 ? <Empty>{tx('Bu ay hareket yok.', 'No movements this month.')}</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[720px]">
                <THead tint="#faf7f2">
                  <th className={th}>{tx('Tarih', 'Date')}</th>
                  <th className={th}>{tx('Hareket', 'Movement')}</th>
                  <th className={th}>{tx('Açıklama', 'Description')}</th>
                  <th className={`${th} text-right`}>{tx('Giren', 'In')}</th>
                  <th className={`${th} text-right`}>{tx('Çıkan', 'Out')}</th>
                  <th className={`${th} text-right`}>{tx('Bakiye', 'Balance')}</th>
                </THead>
                <tbody>
                  {movements.map(m => (
                    <tr key={`${m.kind}-${m.ref_id}`} className="border-t border-hairline">
                      <td className="px-3 py-2 whitespace-nowrap">{fmtDate(m.day, lang)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                          {Number(m.amount_in) > 0 ? <ArrowDownLeft size={13} color="#16A34A" /> : <ArrowUpRight size={13} color="#EF4444" />}
                          {moveLabel(m.kind)}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <p>{m.description}</p>
                        {m.notes && <p className="text-xs text-muted">{m.notes}</p>}
                        {m.currency !== acc.currency && <Badge tone="amber">{m.currency}</Badge>}
                      </td>
                      <td className="px-3 py-2 text-right tabular text-green-600">{Number(m.amount_in) > 0 ? money(m.amount_in, m.currency) : ''}</td>
                      <td className="px-3 py-2 text-right tabular text-red-500">{Number(m.amount_out) > 0 ? money(m.amount_out, m.currency) : ''}</td>
                      <td className="px-3 py-2 text-right tabular font-semibold">{m.balance == null ? '' : money(m.balance, acc.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {transfer && <TransferForm accounts={accounts.filter(a => a.active)} tx={tx} onClose={() => setTransfer(false)} onSaved={done} />}
      {opening && <OpeningForm account={opening} tx={tx} onClose={() => setOpening(null)} onSaved={done} />}
    </>
  )
}

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 overflow-y-auto" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-white rounded-2xl border border-line w-full max-w-lg my-12 shadow-lg">
        <div className="flex items-center gap-2 px-4 py-3 rounded-t-2xl border-b border-line" style={{ background: TINT.accounts }}>
          <ArrowLeftRight size={16} color="#E8673A" />
          <p className="text-sm font-semibold flex-1">{title}</p>
          <button onClick={onClose} aria-label="×" className="p-1 rounded-lg hover:bg-white/60"><X size={16} /></button>
        </div>
        <div className="p-4 space-y-3">{children}</div>
        <div className="flex justify-end gap-2 px-4 py-3 border-t border-line">{footer}</div>
      </div>
    </div>
  )
}

/** Virman: money moved from one account to another. */
function TransferForm({ accounts, tx, onClose, onSaved }: { accounts: Account[]; tx: Tx; onClose: () => void; onSaved: (t: string) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [from, setFrom] = useState<number | null>(null)
  const [to, setTo] = useState<number | null>(null)
  const [date, setDate] = useState(today())
  const [amount, setAmount] = useState('')
  const [toAmount, setToAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const fa = accounts.find(a => a.id === from), ta = accounts.find(a => a.id === to)
  const cross = !!fa && !!ta && fa.currency !== ta.currency
  const input = `${field} w-full mt-1`

  async function save() {
    setError('')
    const v = parseAmount(amount), tv = cross ? parseAmount(toAmount) : v
    if (!fa || !ta) return setError(tx('İki hesabı da seçin.', 'Choose both accounts.'))
    if (fa.id === ta.id) return setError(tx('Aynı hesap seçilemez.', 'Choose two different accounts.'))
    if (v === null || Number.isNaN(v) || v <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    if (tv === null || Number.isNaN(tv) || tv <= 0) return setError(tx('Karşı hesaba geçen tutarı yazın.', 'Enter the amount received.'))
    setSaving(true)
    const { error } = await supabase.from('account_transfers')
      .insert({ from_account: fa.id, to_account: ta.id, transfer_date: date, amount: v, to_amount: tv, notes: notes.trim() || null })
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(tx(`${money(v, fa.currency)} ${fa.name} → ${ta.name} virman kaydedildi.`, `Transfer of ${money(v, fa.currency)} ${fa.name} → ${ta.name} saved.`))
  }

  return (
    <Modal title={tx('Virman (hesaplar arası)', 'Transfer between accounts')} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold">{tx('Çıkan hesap', 'From account')}
          <select value={from ?? ''} onChange={e => setFrom(e.target.value ? Number(e.target.value) : null)} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">{tx('Giren hesap', 'To account')}
          <select value={to ?? ''} onChange={e => setTo(e.target.value ? Number(e.target.value) : null)} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>
            {accounts.filter(a => a.id !== from).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">{tx('Tarih', 'Date')}
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={input} />
        </label>
        <label className="text-xs font-semibold">{tx('Tutar', 'Amount')} {fa && `(${fa.currency})`}
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
        </label>
        {cross && (
          <label className="text-xs font-semibold col-span-2">{tx(`Giren hesaba geçen tutar (${ta!.currency})`, `Amount received (${ta!.currency})`)}
            <input inputMode="decimal" value={toAmount} onChange={e => setToAmount(e.target.value)} placeholder="0,00" className={`${input} text-right tabular`} />
          </label>
        )}
        <label className="text-xs font-semibold col-span-2">{tx('Not', 'Note')}
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={tx('ör. kasadan bankaya yatırıldı', 'e.g. cash deposited to bank')} className={input} />
        </label>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}

/** Admin: the real balance of an account on a date; movements before that date do not count. */
function OpeningForm({ account, tx, onClose, onSaved }: { account: Account; tx: Tx; onClose: () => void; onSaved: (t: string) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [amount, setAmount] = useState(account.opening_date ? num(account.opening_balance) : '')
  const [date, setDate] = useState(account.opening_date ?? today())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    const v = parseAmount(amount)
    if (v === null || Number.isNaN(v)) return setError(tx('Geçerli bir tutar yazın (eksi olabilir).', 'Enter a valid amount (can be negative).'))
    setSaving(true)
    const { error } = await supabase.from('accounts').update({ opening_balance: v, opening_date: date }).eq('id', account.id)
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(tx(`${account.name} açılış bakiyesi kaydedildi.`, `${account.name} opening balance saved.`))
  }

  return (
    <Modal title={`${tx('Açılış bakiyesi', 'Opening balance')} · ${account.name}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button></>}>
      <p className="text-xs text-muted">{tx('Hesabın o tarihteki gerçek bakiyesini girin (ör. banka ekstresindeki gün sonu bakiyesi). O tarihten önceki hareketler bakiyeye katılmaz.',
        'Enter the account’s real balance on that date (e.g. the end-of-day balance on the bank statement). Movements before that date are not counted.')}</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold">{tx('Tarih', 'Date')}
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className={`${field} w-full mt-1`} />
        </label>
        <label className="text-xs font-semibold">{tx('Bakiye', 'Balance')} ({account.currency})
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} w-full mt-1 text-right tabular`} />
        </label>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}
