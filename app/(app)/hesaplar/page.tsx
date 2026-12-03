'use client'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Landmark, Wallet, UserRound, Globe, Plus, ArrowDownLeft, ArrowUpRight, Coins, Info, ListOrdered, PlusCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { TINT, money, num, parseAmount } from '@/lib/format'
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, THead, field } from '@/components/ui'
import { DateRangeFilter, defaultRange, rangeDates, type Range } from '@/components/DateRange'

type Kind = 'cash' | 'bank' | 'personal' | 'online'
type BalanceRow = {
  id: number; name: string; kind: Kind; currency: string; main_currency: string; entity_id: number; entity: string
  active: boolean; group_name: string | null; bank_name: string | null; holder: string | null; iban: string | null
  swift: string | null; notes: string | null; sort_order: number; opening_amount: number; opening_date: string | null
  total_in: number; total_out: number; balance: number; expected: number; expected_overdue: number; last_movement: string | null
}
type Account = Omit<BalanceRow, 'currency' | 'opening_amount' | 'opening_date' | 'total_in' | 'total_out' | 'balance' | 'expected' | 'expected_overdue' | 'last_movement'> & {
  lines: { currency: string; balance: number; expected: number; expected_overdue: number; opening_amount: number; opening_date: string | null }[]
}
type Movement = {
  day: string; kind: 'payment' | 'expense' | 'transfer_in' | 'transfer_out' | 'move'; ref_id: number
  description: string | null; notes: string | null; currency: string; amount_in: number; amount_out: number; balance: number
}
type Tx = (tr: string, en: string) => string

const ICON: Record<Kind, typeof Wallet> = { cash: Wallet, bank: Landmark, personal: UserRound, online: Globe }
const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF']
// Banknotes in use, largest first (TRY also has the 1 lira coin for small change).
const NOTES: Record<string, number[]> = {
  TRY: [200, 100, 50, 20, 10, 5, 1], USD: [100, 50, 20, 10, 5, 2, 1], EUR: [500, 200, 100, 50, 20, 10, 5],
  GBP: [50, 20, 10, 5], AED: [1000, 500, 200, 100, 50, 20, 10, 5], CHF: [1000, 200, 100, 50, 20, 10],
  CAD: [100, 50, 20, 10, 5], AUD: [100, 50, 20, 10, 5],
}
const today = () => new Date().toLocaleDateString('sv-SE')

export default function AccountsPage() {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const admin = me?.role === 'admin'
  const { lang, tx } = useLang()

  const [rows, setRows] = useState<BalanceRow[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [tab, setTab] = useState<'moves' | 'count' | 'info'>('moves')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const [form, setForm] = useState<'transfer' | 'move' | 'new' | null>(null)
  const [showInactive, setShowInactive] = useState(false)

  useEffect(() => {
    supabase.rpc('account_balances').then(({ data, error }) => {
      if (error) return setError(error.message)
      const r = data as BalanceRow[]
      setRows(r)
      setSelected(s => s ?? r[0]?.id ?? null)
    })
  }, [supabase, reload])

  const accounts: Account[] = useMemo(() => {
    const map = new Map<number, Account>()
    for (const r of rows) {
      let a = map.get(r.id)
      if (!a) {
        const { currency: _c, opening_amount: _o, opening_date: _d, total_in: _i, total_out: _x, balance: _b, expected: _e, expected_overdue: _eo, last_movement: _l, ...info } = r
        void _c; void _o; void _d; void _i; void _x; void _b; void _e; void _eo; void _l
        a = { ...info, lines: [] }
        map.set(r.id, a)
      }
      const used = Number(r.balance) !== 0 || Number(r.expected) !== 0 || r.opening_date || r.currency === r.main_currency
      if (used) a.lines.push({ currency: r.currency, balance: Number(r.balance), expected: Number(r.expected), expected_overdue: Number(r.expected_overdue), opening_amount: Number(r.opening_amount), opening_date: r.opening_date })
    }
    return [...map.values()]
  }, [rows])

  const visible = accounts.filter(a => a.active || showInactive)
  const acc = accounts.find(a => a.id === selected)
  const totals = visible.filter(a => a.active).flatMap(a => a.lines).reduce<Record<string, number>>((t, l) => { t[l.currency] = (t[l.currency] ?? 0) + l.balance; return t }, {})
  const expected = visible.filter(a => a.active).flatMap(a => a.lines).reduce<Record<string, number>>((t, l) => { if (l.expected) t[l.currency] = (t[l.currency] ?? 0) + l.expected; return t }, {})
  const kindLabel = (k: Kind) => ({ cash: tx('Kasa', 'Cash'), bank: tx('Banka', 'Bank'), personal: tx('Şahsi', 'Personal'), online: tx('Online', 'Online') })[k]
  const done = (text: string) => { setForm(null); setMessage(text); setReload(r => r + 1) }

  return (
    <>
      <PageHeader title={tx('Kasa & Hesaplar', 'Cash & Accounts')}
        subtitle={tx('Bakiye = açılış + tahsilatlar − giderler ± virmanlar ± kasa hareketleri. Virmanlar gelir/gider sayılmaz.',
          'Balance = opening + payments − expenses ± transfers ± cash moves. Transfers are not income or expense.')}>
        {finance && <Button variant="ghost" onClick={() => { setMessage(''); setForm('move') }}><span className="inline-flex items-center gap-1.5"><PlusCircle size={15} /> {tx('Kasa hareketi', 'Cash move')}</span></Button>}
        {finance && <Button onClick={() => { setMessage(''); setForm('transfer') }}><span className="inline-flex items-center gap-1.5"><ArrowLeftRight size={15} /> {tx('Virman', 'Transfer')}</span></Button>}
        {admin && <Button variant="ghost" onClick={() => { setMessage(''); setForm('new') }}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Yeni hesap', 'New account')}</span></Button>}
      </PageHeader>

      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}

      {/* Totals */}
      <div className="grid sm:grid-cols-2 gap-3 mb-3">
        <Card className="p-4" tint={TINT.accounts}>
          <p className="text-xs font-semibold text-muted">{tx('Hesaplardaki para', 'Money in the accounts')}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1">
            {Object.entries(totals).map(([c, v]) => <span key={c} className="text-lg font-bold tabular" style={{ color: v < 0 ? '#EF4444' : undefined }}>{money(v, c, false)}</span>)}
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-muted">{tx('Gelecek tahsilat (müşterilerin atanmış hesaplarına göre)', 'Expected payments (by customers’ assigned accounts)')}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1">
            {Object.keys(expected).length === 0
              ? <span className="text-sm text-muted">{tx('Henüz müşterilere hesap atanmadı.', 'No accounts assigned to customers yet.')}</span>
              : Object.entries(expected).map(([c, v]) => <span key={c} className="text-lg font-bold tabular text-green-700">{money(v, c, false)}</span>)}
          </div>
        </Card>
      </div>

      {/* Account cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 mb-2">
        {visible.flatMap((a, i) => {
          const Icon = ICON[a.kind]
          const on = a.id === selected
          const groupStart = a.group_name && visible[i - 1]?.group_name !== a.group_name
          const group = groupStart ? visible.filter(x => x.group_name === a.group_name) : []
          const groupTotals = group.flatMap(x => x.lines).reduce<Record<string, number>>((t, l) => { t[l.currency] = (t[l.currency] ?? 0) + l.balance; return t }, {})
          const groupCard = groupStart ? [(
            <div key={`g-${a.group_name}`} className="rounded-2xl p-3 border border-line" style={{ background: TINT.accounts }}>
              <div className="flex items-center gap-2"><span className="w-7 h-7 rounded-lg flex items-center justify-center bg-white/70"><Wallet size={14} /></span>
                <span className="text-sm font-bold flex-1">{a.group_name}</span><span className="text-[11px] text-muted">{tx('Toplam', 'Total')}</span></div>
              <div className="mt-2 space-y-0.5">
                {Object.entries(groupTotals).map(([c, v]) => <p key={c} className="text-base font-bold tabular">{money(v, c)}</p>)}
              </div>
              <p className="text-[11px] text-muted mt-1">{group.map(x => x.name.replace(/^Terapi-/, '')).join(' + ')}</p>
            </div>
          )] : []
          const card = (
            <button key={a.id} onClick={() => setSelected(a.id)} className="text-left bg-white rounded-2xl p-3 border transition-all hover:shadow-sm"
              style={{ borderColor: on ? '#E8673A' : '#ede9e3', boxShadow: on ? '0 0 0 1px #E8673A' : undefined, opacity: a.active ? 1 : 0.5 }}>
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: TINT.accounts }}><Icon size={14} /></span>
                <span className="text-sm font-semibold truncate flex-1">{a.name}</span>
                <span className="text-[11px] text-muted">{kindLabel(a.kind)}</span>
              </div>
              <div className="mt-2 space-y-0.5">
                {a.lines.map(l => (
                  <div key={l.currency} className="flex items-baseline justify-between gap-2">
                    <span className="text-base font-bold tabular" style={{ color: l.balance < 0 ? '#EF4444' : '#4A4A4A' }}>{money(l.balance, l.currency)}</span>
                    {l.expected > 0 && <span className="text-[11px] text-green-700 tabular" title={tx('Gelecek tahsilat', 'Expected')}>+{money(l.expected, l.currency, false)}</span>}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted mt-1 truncate">
                {[a.holder, a.bank_name, a.entity === 'Terapi Media Global' ? 'Global' : null].filter(Boolean).join(' · ')}
                {a.lines.every(l => !l.opening_date) && <> · <span className="text-amber-600">{tx('açılış yok', 'no opening')}</span></>}
              </p>
            </button>
          )
          return [...groupCard, card]
        })}
      </div>
      {accounts.some(a => !a.active) && (
        <label className="flex items-center gap-2 text-xs text-muted mb-4"><input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} /> {tx('Pasif hesapları da göster', 'Show inactive accounts')}</label>
      )}

      {acc && (
        <Card className="mt-3" tint={TINT.accounts} icon={(() => { const I = ICON[acc.kind]; return <I size={16} color="#E8673A" /> })()}
          title={<span>{acc.name} <span className="font-normal text-muted">· {acc.entity}</span></span>}
          action={<div className="flex gap-1 p-1 rounded-xl bg-white border border-line">
            {([['moves', tx('Hareketler', 'Movements'), ListOrdered], ['count', tx('Kasa sayımı', 'Cash count'), Coins], ['info', tx('Hesap bilgileri', 'Details'), Info]] as const).map(([k, label, I]) => (
              <button key={k} onClick={() => setTab(k)} className="px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                style={tab === k ? { background: '#E8673A', color: '#fff' } : { color: '#4A4A4A' }}><I size={13} /> {label}</button>
            ))}
          </div>}>
          {tab === 'moves' && <MovesTab key={`m${acc.id}${reload}`} acc={acc} tx={tx} lang={lang} />}
          {tab === 'count' && <CountTab key={`c${acc.id}${reload}`} acc={acc} canSave={finance} tx={tx} lang={lang} onSaved={done} />}
          {tab === 'info' && <AccountForm key={`i${acc.id}${reload}`} acc={acc} canEdit={admin} tx={tx} onSaved={done} />}
        </Card>
      )}

      {form === 'transfer' && <TransferForm accounts={accounts.filter(a => a.active)} tx={tx} onClose={() => setForm(null)} onSaved={done} />}
      {form === 'move' && <MoveForm accounts={accounts.filter(a => a.active)} tx={tx} onClose={() => setForm(null)} onSaved={done} />}
      {form === 'new' && (
        <Modal title={tx('Yeni hesap', 'New account')} icon={<Plus size={16} color="#E8673A" />} tint={TINT.accounts} onClose={() => setForm(null)} wide>
          <AccountForm acc={null} canEdit tx={tx} onSaved={done} />
        </Modal>
      )}
    </>
  )
}

/* ───────────── Movements ───────────── */
function MovesTab({ acc, tx, lang }: { acc: Account; tx: Tx; lang: 'tr' | 'en' }) {
  const { sort: movementSort, toggle: movementToggle } = useSort<'date' | 'kind' | 'desc' | 'incoming' | 'outgoing' | 'balance'>({ key: 'date', dir: 'desc' })
  const supabase = useMemo(() => createClient(), [])
  const [currency, setCurrency] = useState(acc.lines[0]?.currency ?? acc.main_currency)
  const [range, setRange] = useState<Range>(defaultRange('3m'))
  const [rows, setRows] = useState<Movement[] | null>(null)

  useEffect(() => {
    let live = true
    const { from, to } = rangeDates(range)
    supabase.rpc('account_statement', { p_account: acc.id, p_currency: currency, p_from: from, p_to: to })
      .then(({ data }) => { if (live) setRows((data as Movement[]) ?? []) })
    return () => { live = false }
  }, [supabase, acc.id, currency, range])

  const line = acc.lines.find(l => l.currency === currency)
  const label = (k: Movement['kind']) => ({
    payment: tx('Tahsilat', 'Payment in'), expense: tx('Gider', 'Expense'),
    transfer_in: tx('Virman (gelen)', 'Transfer in'), transfer_out: tx('Virman (giden)', 'Transfer out'), move: tx('Kasa hareketi', 'Cash move'),
  })[k]
  const sumIn = (rows ?? []).reduce((s, m) => s + Number(m.amount_in), 0)
  const sumOut = (rows ?? []).reduce((s, m) => s + Number(m.amount_out), 0)

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line">
        <div className="flex gap-1">
          {acc.lines.map(l => (
            <button key={l.currency} onClick={() => { setRows(null); setCurrency(l.currency) }} className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={currency === l.currency ? { background: '#E8673A', color: '#fff' } : { background: '#F7F6FB' }}>{l.currency}</button>
          ))}
        </div>
        <DateRangeFilter value={range} onChange={r => { setRows(null); setRange(r) }} />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-2.5 text-sm border-b border-line">
        <span>{tx('Açılış', 'Opening')}: <b className="tabular">{money(line?.opening_amount ?? 0, currency)}</b>
          <span className="text-xs text-muted"> {line?.opening_date ? fmtDate(line.opening_date, lang) : tx('(girilmedi)', '(not set)')}</span></span>
        <span>{tx('Giren', 'In')}: <b className="tabular text-green-600">{money(sumIn, currency)}</b></span>
        <span>{tx('Çıkan', 'Out')}: <b className="tabular text-red-500">{money(sumOut, currency)}</b></span>
        <span className="ml-auto">{tx('Güncel bakiye', 'Balance')}: <b className="tabular">{money(line?.balance ?? 0, currency)}</b></span>
      </div>
      {rows === null ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : rows.length === 0 ? <Empty>{tx('Bu aralıkta hareket yok.', 'No movements in this range.')}</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <THead tint="#faf7f2">
              <SortTh k="date" sort={movementSort} onSort={movementToggle}>{tx('Tarih', 'Date')}</SortTh><SortTh k="kind" sort={movementSort} onSort={movementToggle} firstDir="asc">{tx('Hareket', 'Movement')}</SortTh><SortTh k="desc" sort={movementSort} onSort={movementToggle} firstDir="asc">{tx('Açıklama', 'Description')}</SortTh>
              <SortTh k="incoming" sort={movementSort} onSort={movementToggle} align="right">{tx('Giren', 'In')}</SortTh><SortTh k="outgoing" sort={movementSort} onSort={movementToggle} align="right">{tx('Çıkan', 'Out')}</SortTh><SortTh k="balance" sort={movementSort} onSort={movementToggle} align="right">{tx('Bakiye', 'Balance')}</SortTh>
            </THead>
            <tbody>
              {sortRows(rows, movementSort, (m, key) => ({
                date: m.day,
                kind: label(m.kind),
                desc: m.description,
                incoming: Number(m.amount_in) || null,
                outgoing: Number(m.amount_out) || null,
                balance: Number(m.balance),
              })[key]).map(m => (
                <tr key={`${m.kind}-${m.ref_id}`} className="border-t border-hairline">
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(m.day, lang)}</td>
                  <td className="px-3 py-2 whitespace-nowrap"><span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    {Number(m.amount_in) > 0 ? <ArrowDownLeft size={13} color="#16A34A" /> : <ArrowUpRight size={13} color="#EF4444" />}{label(m.kind)}</span></td>
                  <td className="px-3 py-2"><p>{m.description}</p>{m.notes && <p className="text-xs text-muted">{m.notes}</p>}</td>
                  <td className="px-3 py-2 text-right tabular text-green-600">{Number(m.amount_in) > 0 ? money(m.amount_in, currency) : ''}</td>
                  <td className="px-3 py-2 text-right tabular text-red-500">{Number(m.amount_out) > 0 ? money(m.amount_out, currency) : ''}</td>
                  <td className="px-3 py-2 text-right tabular font-semibold">{money(m.balance, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

/* ───────────── Banknote count ───────────── */
type CountRow = { id: number; currency: string; counted_on: string; total: number; system_balance: number | null; notes: string | null; cash_count_lines: { denomination: number; pieces: number }[] }

function CountTab({ acc, canSave, tx, lang, onSaved }: { acc: Account; canSave: boolean; tx: Tx; lang: 'tr' | 'en'; onSaved: (t: string) => void }) {
  const { sort: noteSort, toggle: noteToggle } = useSort<'denomination' | 'pieces' | 'total'>({ key: 'denomination', dir: 'desc' })
  const supabase = useMemo(() => createClient(), [])
  const currencies = acc.lines.map(l => l.currency)
  const [currency, setCurrency] = useState(currencies[0] ?? acc.main_currency)
  const [pieces, setPieces] = useState<Record<number, string>>({})
  const [date, setDate] = useState(today())
  const [notes, setNotes] = useState('')
  const [history, setHistory] = useState<CountRow[]>([])
  const [open, setOpen] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('cash_counts').select('id, currency, counted_on, total, system_balance, notes, cash_count_lines(denomination, pieces)')
      .eq('account_id', acc.id).order('counted_on', { ascending: false }).order('id', { ascending: false }).limit(50)
      .then(({ data }) => setHistory((data as CountRow[]) ?? []))
  }, [supabase, acc.id])

  const notesList = NOTES[currency] ?? [100, 50, 20, 10, 5]
  const total = notesList.reduce((s, d) => s + d * (Number(pieces[d]) || 0), 0)
  const system = acc.lines.find(l => l.currency === currency)?.balance ?? 0
  const diff = total - system

  // Start from the last count of this currency.
  function fromLast() {
    const last = history.find(h => h.currency === currency)
    if (last) setPieces(Object.fromEntries(last.cash_count_lines.map(l => [Number(l.denomination), String(l.pieces)])))
  }

  async function save() {
    setSaving(true); setError('')
    const lines = notesList.map(d => ({ denomination: d, pieces: Number(pieces[d]) || 0 })).filter(l => l.pieces > 0)
    const { error } = await supabase.rpc('save_cash_count', { p_account: acc.id, p_currency: currency, p_date: date, p_lines: lines, p_notes: notes })
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(tx(`${acc.name} ${currency} sayımı kaydedildi: ${money(total, currency)}.`, `${acc.name} ${currency} count saved: ${money(total, currency)}.`))
  }

  return (
    <div className="grid lg:grid-cols-2 gap-0 lg:divide-x divide-line">
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {[...new Set([...currencies, 'TRY', 'USD', 'EUR', 'GBP'])].map(c => (
            <button key={c} onClick={() => { setCurrency(c); setPieces({}) }} className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={currency === c ? { background: '#E8673A', color: '#fff' } : { background: '#F7F6FB' }}>{c}</button>
          ))}
          <button onClick={fromLast} className="ml-auto text-xs text-brand hover:underline">{tx('Son sayımdan doldur', 'Fill from last count')}</button>
        </div>
        <table className="w-full text-sm">
          <THead tint="#faf7f2"><SortTh k="denomination" sort={noteSort} onSort={noteToggle}>{tx('Banknot', 'Note')}</SortTh><SortTh k="pieces" sort={noteSort} onSort={noteToggle} align="right">{tx('Adet', 'Pieces')}</SortTh><SortTh k="total" sort={noteSort} onSort={noteToggle} align="right">{tx('Toplam', 'Total')}</SortTh></THead>
          <tbody>
            {sortRows(notesList, noteSort, (d, key) => ({
                denomination: d,
                pieces: Number(pieces[d]) || 0,
                total: d * (Number(pieces[d]) || 0),
              })[key]).map(d => (
              <tr key={d} className="border-t border-hairline">
                <td className="px-3 py-1.5 font-semibold tabular">{money(d, currency, false)}</td>
                <td className="px-3 py-1.5 text-right">
                  <input inputMode="numeric" value={pieces[d] ?? ''} onChange={e => setPieces(p => ({ ...p, [d]: e.target.value.replace(/\D/g, '') }))}
                    disabled={!canSave} placeholder="0" className="w-24 px-2 py-1 rounded-lg border border-line text-right tabular" aria-label={`${d} ${currency}`} />
                </td>
                <td className="px-3 py-1.5 text-right tabular">{Number(pieces[d]) ? money(d * Number(pieces[d]), currency, false) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="rounded-xl bg-bg px-4 py-3 text-sm space-y-1">
          <p className="flex justify-between"><span>{tx('Sayılan', 'Counted')}</span><b className="tabular">{money(total, currency)}</b></p>
          <p className="flex justify-between"><span>{tx('Sistemdeki bakiye', 'System balance')}</span><b className="tabular">{money(system, currency)}</b></p>
          <p className="flex justify-between"><span>{tx('Fark', 'Difference')}</span>
            <b className="tabular" style={{ color: Math.abs(diff) < 0.005 ? '#16A34A' : '#EF4444' }}>{diff > 0 ? '+' : ''}{money(diff, currency)}</b></p>
        </div>
        {canSave && (
          <div className="flex flex-wrap gap-2 items-center">
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className={field} />
            <input value={notes} onChange={e => setNotes(e.target.value)} placeholder={tx('Not', 'Note')} className={`${field} flex-1 min-w-32`} />
            <Button onClick={save} disabled={saving || total === 0}>{saving ? '…' : tx('Sayımı kaydet', 'Save count')}</Button>
          </div>
        )}
        {Math.abs(diff) >= 0.005 && total > 0 && <p className="text-[11px] text-muted">{tx('Fark kalırsa “Kasa hareketi” ile düzeltme girilebilir.', 'If a difference remains, record a correction with “Cash move”.')}</p>}
        {error && <Notice tone="red">{error}</Notice>}
      </div>
      <div className="p-4">
        <p className="text-sm font-semibold mb-2">{tx('Geçmiş sayımlar', 'Past counts')}</p>
        {history.length === 0 ? <p className="text-xs text-muted">{tx('Henüz sayım yok.', 'No counts yet.')}</p> : (
          <div className="divide-y divide-line">
            {history.map(h => {
              const d = Number(h.total) - Number(h.system_balance ?? 0)
              return (
                <div key={h.id} className="py-2">
                  <button onClick={() => setOpen(open === h.id ? null : h.id)} className="w-full flex items-center gap-3 text-sm text-left">
                    <span className="text-xs text-muted w-20">{fmtDate(h.counted_on, lang)}</span>
                    <Badge>{h.currency}</Badge>
                    <b className="tabular flex-1">{money(h.total, h.currency)}</b>
                    <span className="text-xs tabular" style={{ color: Math.abs(d) < 0.005 ? '#16A34A' : '#EF4444' }}>{Math.abs(d) < 0.005 ? tx('tutuyor', 'matches') : `${d > 0 ? '+' : ''}${money(d, h.currency)}`}</span>
                  </button>
                  {open === h.id && (
                    <div className="mt-1 ml-24 text-xs text-muted space-y-0.5">
                      {h.cash_count_lines.sort((a, b) => b.denomination - a.denomination).map(l => (
                        <p key={l.denomination}>{money(l.denomination, h.currency, false)} × {l.pieces} = {money(l.denomination * l.pieces, h.currency, false)}</p>
                      ))}
                      {h.notes && <p className="italic">{h.notes}</p>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

/* ───────────── Account details + opening balances ───────────── */
function AccountForm({ acc, canEdit, tx, onSaved }: { acc: Account | null; canEdit: boolean; tx: Tx; onSaved: (t: string) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [v, setV] = useState({
    name: acc?.name ?? '', kind: acc?.kind ?? 'bank', bank_name: acc?.bank_name ?? '', holder: acc?.holder ?? '',
    iban: acc?.iban ?? '', swift: acc?.swift ?? '', currency: acc?.main_currency ?? 'TRY', entity_id: acc?.entity_id ?? 1,
    group_name: acc?.group_name ?? '', notes: acc?.notes ?? '', active: acc?.active ?? true,
  })
  const [openings, setOpenings] = useState(acc?.lines.filter(l => l.opening_date).map(l => ({ currency: l.currency, amount: num(l.opening_amount), date: l.opening_date! })) ?? [])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? [])) }, [supabase])
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setV(s => ({ ...s, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }))

  async function save() {
    if (!v.name.trim()) return setError(tx('Hesap adını yazın.', 'Enter the account name.'))
    for (const o of openings) { const a = parseAmount(o.amount); if (a === null || Number.isNaN(a) || !o.date) return setError(tx('Açılış satırlarında tutar ve tarih gerekli.', 'Opening rows need an amount and a date.')) }
    if (new Set(openings.map(o => o.currency)).size !== openings.length) return setError(tx('Her para birimi için tek açılış satırı olabilir.', 'One opening row per currency.'))
    setSaving(true); setError('')
    const row = { ...v, name: v.name.trim(), entity_id: Number(v.entity_id), group_name: v.group_name.trim() || null,
      bank_name: v.bank_name.trim() || null, holder: v.holder.trim() || null, iban: v.iban.trim() || null, swift: v.swift.trim() || null, notes: v.notes.trim() || null }
    const res = acc ? await supabase.from('accounts').update(row).eq('id', acc.id).select('id').single()
      : await supabase.from('accounts').insert(row).select('id').single()
    if (res.error) { setSaving(false); return setError(res.error.message) }
    const id = res.data.id
    await supabase.from('account_openings').delete().eq('account_id', id)
    if (openings.length) {
      const { error } = await supabase.from('account_openings').insert(openings.map(o => ({ account_id: id, currency: o.currency, amount: parseAmount(o.amount), opening_date: o.date })))
      if (error) { setSaving(false); return setError(error.message) }
    }
    setSaving(false)
    onSaved(acc ? tx(`${row.name} güncellendi.`, `${row.name} updated.`) : tx(`${row.name} eklendi.`, `${row.name} added.`))
  }

  const label = 'text-xs font-semibold block'
  const input = `${field} w-full mt-1`
  return (
    <div className="p-4 space-y-4">
      {!canEdit && <Notice>{tx('Hesap bilgilerini sadece admin değiştirebilir.', 'Only an admin can change account details.')}</Notice>}
      <fieldset disabled={!canEdit} className="space-y-3">
        <div className="grid sm:grid-cols-3 gap-3">
          <label className={label}>{tx('Hesap adı', 'Account name')} *<input value={v.name} onChange={set('name')} className={input} /></label>
          <label className={label}>{tx('Tür', 'Type')}
            <select value={v.kind} onChange={set('kind')} className={input}>
              <option value="cash">{tx('Kasa', 'Cash')}</option><option value="bank">{tx('Banka', 'Bank')}</option>
              <option value="online">{tx('Online (Wise vb.)', 'Online (Wise etc.)')}</option><option value="personal">{tx('Şahsi', 'Personal')}</option>
            </select></label>
          <label className={label}>{tx('Şirket', 'Company')}
            <select value={v.entity_id} onChange={set('entity_id')} className={input}>{entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <label className={label}>{tx('Banka adı', 'Bank')}<input value={v.bank_name} onChange={set('bank_name')} className={input} /></label>
          <label className={label}>{tx('Hesap sahibi', 'Holder')}<input value={v.holder} onChange={set('holder')} className={input} /></label>
          <label className={label}>{tx('Ana para birimi', 'Main currency')}
            <select value={v.currency} onChange={set('currency')} className={input}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></label>
          <label className={`${label} sm:col-span-2`}>IBAN<input value={v.iban} onChange={set('iban')} className={`${input} tabular`} placeholder="TR00 0000 0000 0000 0000 0000 00" /></label>
          <label className={label}>SWIFT / BIC<input value={v.swift} onChange={set('swift')} className={input} /></label>
          <label className={label}>{tx('Grup (ör. Terapi Cash)', 'Group (e.g. Terapi Cash)')}<input value={v.group_name} onChange={set('group_name')} className={input} /></label>
          <label className={`${label} sm:col-span-2`}>{tx('Not', 'Note')}<input value={v.notes} onChange={set('notes')} className={input} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.active} onChange={set('active')} /> {tx('Aktif hesap', 'Active account')}</label>

        <div className="rounded-xl bg-bg p-3 space-y-2">
          <div className="flex items-center"><p className="text-xs font-semibold flex-1">{tx('Açılış bakiyeleri (para birimi başına)', 'Opening balances (per currency)')}</p>
            <button type="button" onClick={() => setOpenings(o => [...o, { currency: CURRENCIES.find(c => !o.some(x => x.currency === c)) ?? 'TRY', amount: '', date: today() }])}
              className="text-xs text-brand hover:underline">+ {tx('Satır ekle', 'Add row')}</button></div>
          {openings.length === 0 && <p className="text-xs text-muted">{tx('Açılış bakiyesi yok. Bakiye ilk hareketten başlar.', 'No opening balance; the balance starts with the first movement.')}</p>}
          {openings.map((o, i) => (
            <div key={i} className="flex flex-wrap gap-2 items-center">
              <select value={o.currency} onChange={e => setOpenings(l => l.map((x, j) => j === i ? { ...x, currency: e.target.value } : x))} className={`${field} bg-white`}>
                {CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>
              <input inputMode="decimal" value={o.amount} onChange={e => setOpenings(l => l.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))}
                placeholder="0,00" className={`${field} bg-white w-36 text-right tabular`} />
              <input type="date" value={o.date} onChange={e => setOpenings(l => l.map((x, j) => j === i ? { ...x, date: e.target.value } : x))} className={`${field} bg-white`} />
              <button type="button" onClick={() => setOpenings(l => l.filter((_, j) => j !== i))} className="text-xs text-red-500 hover:underline">{tx('Kaldır', 'Remove')}</button>
            </div>
          ))}
          <p className="text-[11px] text-muted">{tx('Açılış tarihinden önceki hareketler o para biriminin bakiyesine katılmaz.', 'Movements before the opening date do not count for that currency.')}</p>
        </div>
      </fieldset>
      {error && <Notice tone="red">{error}</Notice>}
      {canEdit && <div className="flex justify-end"><Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button></div>}
    </div>
  )
}

/* ───────────── Transfer (virman / döviz bozdurma) ───────────── */
function TransferForm({ accounts, tx, onClose, onSaved }: { accounts: Account[]; tx: Tx; onClose: () => void; onSaved: (t: string) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [from, setFrom] = useState<number | null>(null)
  const [fromCur, setFromCur] = useState('TRY')
  const [to, setTo] = useState<number | null>(null)
  const [toCur, setToCur] = useState('TRY')
  const [date, setDate] = useState(today())
  const [amount, setAmount] = useState('')
  const [toAmount, setToAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const fa = accounts.find(a => a.id === from), ta = accounts.find(a => a.id === to)
  const cross = fromCur !== toCur
  const input = `${field} w-full mt-1`
  const curOpts = (a?: Account) => [...new Set([...(a?.lines.map(l => l.currency) ?? []), ...CURRENCIES])]

  async function save() {
    setError('')
    const v = parseAmount(amount), tv = cross ? parseAmount(toAmount) : v
    if (!fa || !ta) return setError(tx('İki hesabı da seçin.', 'Choose both accounts.'))
    if (fa.id === ta.id && !cross) return setError(tx('Aynı hesap içinde ancak para birimi değişirse virman yapılır.', 'Within one account, only a currency exchange is a transfer.'))
    if (v === null || Number.isNaN(v) || v <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    if (tv === null || Number.isNaN(tv) || tv <= 0) return setError(tx('Karşı tarafa geçen tutarı yazın.', 'Enter the amount received.'))
    setSaving(true)
    const { error } = await supabase.from('account_transfers').insert({ from_account: fa.id, to_account: ta.id, from_currency: fromCur, to_currency: toCur,
      transfer_date: date, amount: v, to_amount: tv, notes: notes.trim() || null })
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(tx(`Virman kaydedildi: ${money(v, fromCur)} ${fa.name} → ${money(tv, toCur)} ${ta.name}.`, `Transfer saved: ${money(v, fromCur)} ${fa.name} → ${money(tv, toCur)} ${ta.name}.`))
  }

  return (
    <Modal title={tx('Virman / döviz bozdurma', 'Transfer / exchange')} icon={<ArrowLeftRight size={16} color="#E8673A" />} tint={TINT.accounts} onClose={onClose}
      footer={<div className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? '…' : tx('Kaydet', 'Save')}</Button></div>}>
      <p className="text-xs text-muted">{tx('Hesaplar arası para aktarımı ya da aynı kasada döviz bozdurma. Gelir veya gider sayılmaz.', 'Money moved between accounts, or exchanged inside one safe. Not income or expense.')}</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold">{tx('Çıkan hesap', 'From')}
          <select value={from ?? ''} onChange={e => { const id = Number(e.target.value) || null; setFrom(id); const a = accounts.find(x => x.id === id); if (a) setFromCur(a.lines[0]?.currency ?? a.main_currency) }} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="text-xs font-semibold">{tx('Giren hesap', 'To')}
          <select value={to ?? ''} onChange={e => { const id = Number(e.target.value) || null; setTo(id); const a = accounts.find(x => x.id === id); if (a) setToCur(id === from ? toCur : a.lines[0]?.currency ?? a.main_currency) }} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="text-xs font-semibold">{tx('Çıkan para birimi / tutar', 'Currency / amount out')}
          <div className="flex gap-1 mt-1"><select value={fromCur} onChange={e => setFromCur(e.target.value)} className={field}>{curOpts(fa).map(c => <option key={c}>{c}</option>)}</select>
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} flex-1 min-w-0 text-right tabular`} /></div></label>
        <label className="text-xs font-semibold">{tx('Giren para birimi / tutar', 'Currency / amount in')}
          <div className="flex gap-1 mt-1"><select value={toCur} onChange={e => setToCur(e.target.value)} className={field}>{curOpts(ta).map(c => <option key={c}>{c}</option>)}</select>
            <input inputMode="decimal" value={cross ? toAmount : amount} disabled={!cross} onChange={e => setToAmount(e.target.value)} placeholder="0,00" className={`${field} flex-1 min-w-0 text-right tabular`} /></div></label>
        <label className="text-xs font-semibold">{tx('Tarih', 'Date')}<input type="date" value={date} onChange={e => setDate(e.target.value)} className={input} /></label>
        <label className="text-xs font-semibold">{tx('Not', 'Note')}<input value={notes} onChange={e => setNotes(e.target.value)} placeholder={tx('ör. kasadan bankaya', 'e.g. cash to bank')} className={input} /></label>
      </div>
      {cross && parseAmount(amount) && parseAmount(toAmount) ? (
        <p className="text-xs text-muted">{tx('Kur', 'Rate')}: 1 {fromCur} = {num((parseAmount(toAmount) ?? 0) / (parseAmount(amount) ?? 1))} {toCur}</p>
      ) : null}
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}

/* ───────────── Manual cash move ───────────── */
function MoveForm({ accounts, tx, onClose, onSaved }: { accounts: Account[]; tx: Tx; onClose: () => void; onSaved: (t: string) => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [account, setAccount] = useState<number | null>(null)
  const [currency, setCurrency] = useState('TRY')
  const [dir, setDir] = useState<'in' | 'out'>('in')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today())
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const a = accounts.find(x => x.id === account)
  const input = `${field} w-full mt-1`

  async function save() {
    const v = parseAmount(amount)
    if (!a) return setError(tx('Hesap seçin.', 'Choose an account.'))
    if (v === null || Number.isNaN(v) || v <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    if (!notes.trim()) return setError(tx('Açıklama yazın (ör. ortak para koydu, sayım düzeltmesi).', 'Write what it is (e.g. owner deposit, count correction).'))
    setSaving(true); setError('')
    const { error } = await supabase.from('account_moves').insert({ account_id: a.id, currency, amount: dir === 'in' ? v : -v, move_date: date, notes: notes.trim() })
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(tx(`${a.name}: ${dir === 'in' ? '+' : '−'}${money(v, currency)} kasa hareketi kaydedildi.`, `${a.name}: ${dir === 'in' ? '+' : '−'}${money(v, currency)} cash move saved.`))
  }

  return (
    <Modal title={tx('Kasa hareketi', 'Cash move')} icon={<PlusCircle size={16} color="#E8673A" />} tint={TINT.accounts} onClose={onClose}
      footer={<div className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? '…' : tx('Kaydet', 'Save')}</Button></div>}>
      <p className="text-xs text-muted">{tx('Tahsilat, gider ya da virman olmayan para girişi/çıkışı: ortak para koydu/aldı, sayım düzeltmesi, eski borç iadesi vb. Gelir/gider raporlarına girmez.',
        'Money in or out that is not a payment, expense or transfer: an owner deposit or withdrawal, a count correction… Not in income/expense reports.')}</p>
      <div className="flex gap-1 p-1 rounded-xl bg-bg w-fit">
        {([['in', tx('Giriş', 'In')], ['out', tx('Çıkış', 'Out')]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setDir(k)} className="px-4 py-1.5 rounded-lg text-sm font-semibold"
            style={dir === k ? { background: k === 'in' ? '#16A34A' : '#EF4444', color: '#fff' } : {}}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold">{tx('Hesap', 'Account')}
          <select value={account ?? ''} onChange={e => { const id = Number(e.target.value) || null; setAccount(id); const x = accounts.find(y => y.id === id); if (x) setCurrency(x.lines[0]?.currency ?? x.main_currency) }} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>{accounts.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label className="text-xs font-semibold">{tx('Para birimi / tutar', 'Currency / amount')}
          <div className="flex gap-1 mt-1"><select value={currency} onChange={e => setCurrency(e.target.value)} className={field}>{[...new Set([...(a?.lines.map(l => l.currency) ?? []), ...CURRENCIES])].map(c => <option key={c}>{c}</option>)}</select>
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} flex-1 min-w-0 text-right tabular`} /></div></label>
        <label className="text-xs font-semibold">{tx('Tarih', 'Date')}<input type="date" value={date} onChange={e => setDate(e.target.value)} className={input} /></label>
        <label className="text-xs font-semibold">{tx('Açıklama', 'Description')} *<input value={notes} onChange={e => setNotes(e.target.value)} className={input} /></label>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}
