'use client'

import { DateInput } from '@/components/DateInput'

import { PagedRows } from '@/components/Pager'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Landmark, Wallet, UserRound, Globe, Plus, ArrowDownLeft, ArrowUpRight, Coins, Info, ListOrdered, PlusCircle, Pencil, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { TINT, money, num, parseAmount } from '@/lib/format'
import { Badge, Button, Card, Empty, Modal, Notice, PageHeader, THead, field } from '@/components/ui'
import { DateRangeFilter, defaultRange, rangeDates, type Range } from '@/components/DateRange'
import { AccountBalanceTotal, AccountSummaryCard, convertAccountBalance, useAccountRates } from '@/components/AccountBalanceTotal'

type Kind = 'cash' | 'bank' | 'personal' | 'online'
type BalanceRow = {
  id: number; name: string; kind: Kind; currency: string; main_currency: string; entity_id: number; entity: string
  active: boolean; group_name: string | null; bank_name: string | null; holder: string | null; iban: string | null
  swift: string | null; notes: string | null; sort_order: number; opening_amount: number; opening_date: string | null
  bank_address: string | null; transfer_method: string | null
  total_in: number; total_out: number; balance: number; expected: number; expected_overdue: number; last_movement: string | null
}
type Account = Omit<BalanceRow, 'currency' | 'opening_amount' | 'opening_date' | 'total_in' | 'total_out' | 'balance' | 'expected' | 'expected_overdue' | 'last_movement'> & {
  lines: { currency: string; balance: number; expected: number; expected_overdue: number; opening_amount: number; opening_date: string | null }[]
}
type Movement = {
  day: string; kind: 'payment' | 'expense' | 'transfer_in' | 'transfer_out' | 'move'; ref_id: number
  description: string | null; notes: string | null; currency: string; amount_in: number; amount_out: number; balance: number
}
type TransferSource = { id: number; currency: string; amount?: number; notes?: string }
type AccountChange = { payment_id: number | null; expense_id: number | null; changed_by_name: string | null; changed_at: string; from: { name: string } | null }
type Tx = (tr: string, en: string) => string

const ICON: Record<Kind, typeof Wallet> = { cash: Wallet, bank: Landmark, personal: UserRound, online: Globe }
const TERAPI_CASH_GROUP = 'Terapi Cash'
const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF']
// Banknotes in use, largest first (TRY also has the 1 lira coin for small change).
const NOTES: Record<string, number[]> = {
  TRY: [200, 100, 50, 20, 10, 5, 1], USD: [100, 50, 20, 10, 5, 2, 1], EUR: [500, 200, 100, 50, 20, 10, 5],
  GBP: [50, 20, 10, 5], AED: [1000, 500, 200, 100, 50, 20, 10, 5], CHF: [1000, 200, 100, 50, 20, 10],
  CAD: [100, 50, 20, 10, 5], AUD: [100, 50, 20, 10, 5],
}
const today = () => new Date().toLocaleDateString('sv-SE')

function CurrencyTile({ currency, amount, children }: { currency: string; amount: number; children?: React.ReactNode }) {
  return <div className="min-w-24 rounded-lg border border-line bg-bg/50 px-3 py-2">
    <p className="text-xs text-gray-600">{currency}</p>
    <p className={`text-lg font-bold tabular ${amount < 0 ? 'text-red-700' : ''}`}>{money(amount, currency)}</p>
    {children}
  </div>
}

export default function AccountsPage() {
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const admin = me?.role === 'admin'
  const { lang, tx } = useLang()
  const [displayCurrency, setDisplayCurrency] = useState('TRY')
  const exchange = useAccountRates()

  const [rows, setRows] = useState<BalanceRow[] | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [tab, setTab] = useState<'moves' | 'count' | 'info'>('moves')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const [form, setForm] = useState<'transfer' | 'move' | 'new' | 'edit' | null>(null)
  const [transferSource, setTransferSource] = useState<TransferSource | null>(null)
  const [reassign, setReassign] = useState<{ accountId: number; movement: Movement } | null>(null)
  const [showInactive, setShowInactive] = useState(false)

  useEffect(() => {
    let live = true
    supabase.rpc('account_balances').then(({ data, error }) => {
      if (!live) return
      if (error) return setError(error.message)
      const r = data as BalanceRow[]
      setError('')
      setRows(r)
      setSelected(s => s ?? r[0]?.id ?? null)
    })
    return () => { live = false }
  }, [supabase, reload])

  const accounts: Account[] = useMemo(() => {
    const map = new Map<number, Account>()
    for (const r of rows ?? []) {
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
  const acc = visible.find(a => a.id === selected) ?? visible[0]
  const activeLines = accounts.filter(a => a.active).flatMap(a => a.lines)
  const expected = activeLines.reduce<Record<string, number>>((t, l) => { if (l.expected) t[l.currency] = (t[l.currency] ?? 0) + l.expected; return t }, {})
  const cash = accounts.filter(a => a.active && a.group_name === TERAPI_CASH_GROUP).flatMap(a => a.lines)
    .reduce<Record<string, number>>((t, l) => { t[l.currency] = (t[l.currency] ?? 0) + l.balance; return t }, {})
  const kindLabel = (k: Kind) => ({ cash: tx('Kasa', 'Cash'), bank: tx('Banka', 'Bank'), personal: tx('Şahsi', 'Personal'), online: tx('Online', 'Online') })[k]
  const choose = (id: number) => { setSelected(id); setTab('moves') }
  const startTransfer = (source: TransferSource | null = null) => { setMessage(''); setTransferSource(source); setForm('transfer') }
  const done = (text: string) => { setForm(null); setMessage(text); setReload(r => r + 1) }

  return (
    <>
      <PageHeader title={tx('Kasa & Hesaplar', 'Cash & Accounts')} subtitle={tx('Kasa, banka ve şahsi hesapların bakiyesi ve hareketleri. Hesaplar arası transfer Virman ile yapılır.', 'Balances and movements of cash, bank and personal accounts. Move money between them with Transfer.')}>
        {finance && <Button variant="ghost" onClick={() => { setMessage(''); setForm('move') }}><span className="inline-flex items-center gap-1.5"><PlusCircle size={15} /> {tx('Kasa hareketi', 'Cash move')}</span></Button>}
        {finance && <Button onClick={() => startTransfer()}><span className="inline-flex items-center gap-1.5"><ArrowLeftRight size={15} /> {tx('Virman', 'Transfer')}</span></Button>}
        {admin && <Button variant="ghost" onClick={() => { setMessage(''); setForm('new') }}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Yeni hesap', 'New account')}</span></Button>}
      </PageHeader>

      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}

      <div className="mb-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)_minmax(0,1fr)]">
        <AccountBalanceTotal balances={rows} compact currency={displayCurrency} onCurrency={setDisplayCurrency} exchange={exchange} />
        {[
          { title: tx('Terapi Cash', 'Terapi Cash'), values: cash, Icon: Coins },
          { title: tx('Beklenen tahsilat', 'Expected collections'), values: expected, Icon: ArrowDownLeft },
        ].map(({ title, values, Icon }) => <AccountSummaryCard key={title} title={title} icon={<Icon size={16} aria-hidden="true" />}>
          <div className="mt-1 flex flex-wrap gap-1">
            {Object.keys(values).length
              ? Object.entries(values).map(([code, value]) => <CurrencyTile key={code} currency={code} amount={value} />)
              : <span className="text-sm text-gray-600">—</span>}
          </div>
        </AccountSummaryCard>)}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(230px,280px)_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">{tx('Hesaplar', 'Accounts')}</p>
            {accounts.some(a => !a.active) && <label className="flex items-center gap-1.5 text-xs text-gray-600">
              <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} className="accent-brand" />
              {tx('Pasifler', 'Inactive')}
            </label>}
          </div>
          <div className="p-3 lg:hidden">
            <select aria-label={tx('Hesap seç', 'Select account')} value={acc?.id ?? ''} onChange={e => choose(Number(e.target.value))} className={field + ' w-full'}>
              {visible.map(account => {
                const value = convertAccountBalance(account.lines, displayCurrency, exchange.rates)
                return <option key={account.id} value={account.id}>{account.name}{value === null ? '' : ' · ≈ ' + money(value, displayCurrency)}</option>
              })}
            </select>
          </div>
          <ul className="hidden space-y-1 p-2 lg:block">
            {visible.map(account => {
              const Icon = ICON[account.kind]
              const on = account.id === acc?.id
              const value = convertAccountBalance(account.lines, displayCurrency, exchange.rates)
              return <li key={account.id}>
                <button type="button" onClick={() => choose(account.id)} aria-pressed={on}
                  className={'flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ' + (on ? 'bg-brand-soft text-orange-900' : 'hover:bg-bg')}>
                  <Icon size={16} className="shrink-0 text-brand" />
                  <span className="min-w-0 grow">
                    <span className="block truncate text-sm font-semibold">{account.name}</span>
                    <span className="block text-xs text-gray-600">{kindLabel(account.kind)} · <span className="tabular">{value === null ? '—' : '≈ ' + money(value, displayCurrency)}</span></span>
                  </span>
                  {!account.active && <Badge>{tx('Pasif', 'Inactive')}</Badge>}
                </button>
              </li>
            })}
          </ul>
        </Card>
        {acc && (
          <Card className="min-w-0" tint={TINT.accounts} icon={(() => { const I = ICON[acc.kind]; return <I size={16} color="var(--brand)" /> })()}
            title={<span>{acc.name} <span className="font-normal text-muted">· {acc.entity}</span></span>}
            action={<div className="flex gap-1 p-1 rounded-xl bg-white border border-line">
              {([['moves', tx('Hareketler', 'Movements'), ListOrdered], ['count', tx('Kasa sayımı', 'Cash count'), Coins], ['info', tx('Hesap bilgileri', 'Details'), Info]] as const).filter(([key]) => key !== 'count' || acc.kind === 'cash').map(([k, label, I]) => (
                <button key={k} onClick={() => setTab(k)} className="px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                  style={tab === k ? { background: 'var(--brand)', color: 'var(--on-brand)' } : { color: 'color-mix(in srgb, #4A4A4A var(--im), #fff)' }}><I size={13} /> {label}</button>
              ))}
            </div>}>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
              <div className="flex flex-wrap gap-2">
                {acc.lines.map(line => <CurrencyTile key={line.currency} currency={line.currency} amount={line.balance}>
                  {line.expected > 0 && <p className="text-xs text-green-700">{tx('Beklenen', 'Expected')} {money(line.expected, line.currency)}</p>}
                </CurrencyTile>)}
              </div>
              {admin && <Button variant="ghost" onClick={() => setForm('edit')}><span className="inline-flex items-center gap-1.5"><Pencil size={14} />{tx('Hesabı düzenle', 'Edit account')}</span></Button>}
            </div>
            {(tab === 'moves' || (tab === 'count' && acc.kind !== 'cash')) && <MovesTab key={acc.id} acc={acc} tx={tx} lang={lang} reload={reload}
              onReassign={finance ? movement => setReassign({ accountId: acc.id, movement }) : undefined}
              onTransfer={finance && acc.active ? source => startTransfer({ id: acc.id, ...source }) : undefined} />}
            {tab === 'count' && acc.kind === 'cash' && <CountTab key={`c${acc.id}${reload}`} acc={acc} canSave={finance} tx={tx} lang={lang} onSaved={done} />}
            {tab === 'info' && <dl className="grid gap-3 p-4 text-sm sm:grid-cols-2">
              {[
                [tx('Hesap sahibi', 'Holder'), acc.holder],
                [tx('Banka', 'Bank'), acc.bank_name],
                ['IBAN', acc.iban],
                ['SWIFT / BIC', acc.swift],
                [tx('Banka adresi', 'Bank address'), acc.bank_address],
                [tx('Gönderim yöntemi', 'Transfer method'), acc.transfer_method],
                [tx('Grup', 'Group'), acc.group_name],
                [tx('Not', 'Note'), acc.notes],
                ...acc.lines.filter(line => line.opening_date).map(line => [
                  tx('Açılış bakiyesi', 'Opening balance') + ' · ' + line.currency,
                  money(line.opening_amount, line.currency) + ' · ' + fmtDate(line.opening_date, lang),
                ]),
              ].filter(([, value]) => value).map(([label, value]) => <div key={label}>
                <dt className="text-xs text-gray-600">{label}</dt><dd className="mt-0.5 wrap-break-word">{value}</dd>
              </div>)}
            </dl>}
          </Card>
        )}
      </div>

      {reassign && <MovementAccountForm {...reassign} accounts={accounts.filter(a => a.active)} tx={tx}
        onClose={() => setReassign(null)} onSaved={text => { setReassign(null); done(text) }} />}

      {form === 'edit' && acc && admin && <Modal title={tx('Hesabı düzenle', 'Edit account') + ' · ' + acc.name}
        onClose={() => setForm(null)} tint={TINT.accounts} wide>
        <AccountForm acc={acc} canEdit tx={tx} onSaved={done} />
      </Modal>}

      {form === 'transfer' && <TransferForm source={transferSource} accounts={accounts.filter(a => a.active)} tx={tx} onClose={() => setForm(null)} onSaved={done} />}
      {form === 'move' && <MoveForm accounts={accounts.filter(a => a.active)} tx={tx} onClose={() => setForm(null)} onSaved={done} />}
      {form === 'new' && (
        <Modal title={tx('Yeni hesap', 'New account')} icon={<Plus size={16} color="var(--brand)" />} tint={TINT.accounts} onClose={() => setForm(null)} wide>
          <AccountForm acc={null} canEdit tx={tx} onSaved={done} />
        </Modal>
      )}
    </>
  )
}

/* ───────────── Movements ───────────── */
function MovesTab({ acc, tx, lang, reload, onReassign, onTransfer }: {
  acc: Account; tx: Tx; lang: 'tr' | 'en'; reload: number
  onReassign?: (movement: Movement) => void; onTransfer?: (source: Omit<TransferSource, 'id'>) => void
}) {
  const { sort: movementSort, toggle: movementToggle } = useSort<'date' | 'kind' | 'desc' | 'incoming' | 'outgoing' | 'balance'>({ key: 'date', dir: 'desc' })
  const supabase = useMemo(() => createClient(), [])
  const [selectedCurrency, setCurrency] = useState(acc.main_currency)
  const currency = acc.lines.some(line => line.currency === selectedCurrency) ? selectedCurrency : acc.main_currency
  const [range, setRange] = useState<Range>(defaultRange('3m'))
  const [rows, setRows] = useState<Movement[] | null>(null)
  const [removed, setRemoved] = useState(0)
  const [changes, setChanges] = useState<AccountChange[]>([])

  async function removeMove(m: Movement) {
    if (!window.confirm(tx('Bu kasa hareketi silinsin mi? Bu işlem geri alınamaz.', 'Delete this cash move? This cannot be undone.'))) return
    const { error } = await supabase.from('account_moves').delete().eq('id', m.ref_id)
    if (error) return window.alert(error.message)
    setRemoved(r => r + 1)
  }

  useEffect(() => {
    let live = true
    const { from, to } = rangeDates(range)
    supabase.rpc('account_statement', { p_account: acc.id, p_currency: currency, p_from: from, p_to: to })
      .then(({ data }) => { if (live) setRows((data as Movement[]) ?? []) })
    return () => { live = false }
  }, [supabase, acc.id, currency, range, reload, removed])

  // Payments and expenses that were moved here from another account.
  useEffect(() => {
    let live = true
    supabase.from('movement_account_changes')
      .select('payment_id, expense_id, changed_by_name, changed_at, from:accounts!from_account(name)')
      .eq('to_account', acc.id).order('changed_at', { ascending: false })
      .then(({ data }) => { if (live) setChanges((data as unknown as AccountChange[]) ?? []) })
    return () => { live = false }
  }, [supabase, acc.id, reload])
  const changeOf = (m: Movement) => m.kind === 'payment' ? changes.find(c => c.payment_id === m.ref_id)
    : m.kind === 'expense' ? changes.find(c => c.expense_id === m.ref_id) : undefined
  const changeText = (m: Movement) => {
    const c = changeOf(m)
    if (!c) return null
    return [tx(`${c.from?.name ?? '?'} hesabından taşındı`, `Moved from ${c.from?.name ?? '?'}`), fmtDate(c.changed_at, lang), c.changed_by_name].filter(Boolean).join(' · ')
  }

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
            <button key={l.currency} onClick={() => { if (l.currency !== currency) { setRows(null); setCurrency(l.currency) } }} className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={currency === l.currency ? { background: 'var(--brand)', color: 'var(--on-brand)' } : { background: 'color-mix(in srgb, #F7F6FB var(--tm), transparent)' }}>{l.currency}</button>
          ))}
        </div>
        <DateRangeFilter value={range} onChange={r => { setRows(null); setRange(r) }} />
        {onTransfer && <Button variant="ghost" className="ml-auto" onClick={() => onTransfer({ currency })}>
          <span className="inline-flex items-center gap-1.5"><ArrowLeftRight size={14} /> {tx('Bu hesaptan virman', 'Transfer from this account')}</span>
        </Button>}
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
            <THead tint="color-mix(in srgb, #faf7f2 var(--tm), transparent)">
              <SortTh k="date" sort={movementSort} onSort={movementToggle}>{tx('Tarih', 'Date')}</SortTh><SortTh k="kind" sort={movementSort} onSort={movementToggle} firstDir="asc">{tx('Hareket', 'Movement')}</SortTh><SortTh k="desc" sort={movementSort} onSort={movementToggle} firstDir="asc">{tx('Açıklama', 'Description')}</SortTh>
              <SortTh k="incoming" sort={movementSort} onSort={movementToggle} align="right">{tx('Giren', 'In')}</SortTh><SortTh k="outgoing" sort={movementSort} onSort={movementToggle} align="right">{tx('Çıkan', 'Out')}</SortTh><SortTh k="balance" sort={movementSort} onSort={movementToggle} align="right">{tx('Bakiye', 'Balance')}</SortTh>
              {onReassign && <th scope="col" className="px-2"><span className="sr-only">{tx('İşlemler', 'Actions')}</span></th>}
            </THead>
            <PagedRows columns={onReassign ? 7 : 6} rows={sortRows(rows, movementSort, (m, key) => ({
                date: m.day,
                kind: label(m.kind),
                desc: m.description,
                incoming: Number(m.amount_in) || null,
                outgoing: Number(m.amount_out) || null,
                balance: Number(m.balance),
              })[key])} render={m => (
                <tr key={`${m.kind}-${m.ref_id}`} className="border-t border-hairline">
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(m.day, lang)}</td>
                  <td className="px-3 py-2 whitespace-nowrap"><span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    {Number(m.amount_in) > 0 ? <ArrowDownLeft size={13} color="color-mix(in srgb, #16A34A var(--im), #fff)" /> : <ArrowUpRight size={13} color="color-mix(in srgb, #EF4444 var(--im), #fff)" />}{label(m.kind)}</span></td>
                  <td className="px-3 py-2"><p>{m.description}</p>{m.notes && <p className="text-xs text-muted">{m.notes}</p>}
                    {changeText(m) && <p className="text-xs text-brand">{changeText(m)}</p>}</td>
                  <td className="px-3 py-2 text-right tabular text-green-600">{Number(m.amount_in) > 0 ? money(m.amount_in, currency) : ''}</td>
                  <td className="px-3 py-2 text-right tabular text-red-500">{Number(m.amount_out) > 0 ? money(m.amount_out, currency) : ''}</td>
                  <td className="px-3 py-2 text-right tabular font-semibold">{money(m.balance, currency)}</td>
                  {onReassign && <td className="whitespace-nowrap px-2 text-right">
                    {onTransfer && Number(m.amount_in) > 0 && <button type="button"
                      onClick={() => onTransfer({ currency, amount: Number(m.amount_in), notes: m.kind === 'payment' ? `${m.description} ${tx('tahsilatı', 'payment')}` : undefined })}
                      aria-label={tx('Başka hesaba virman yap', 'Transfer to another account')} title={tx('Başka hesaba virman yap', 'Transfer to another account')}
                      className="rounded-lg p-1.5 text-gray-600 hover:bg-brand-soft hover:text-brand"><ArrowLeftRight size={15} aria-hidden="true" /></button>}
                    {(m.kind === 'payment' || m.kind === 'expense') && <button type="button" onClick={() => onReassign(m)}
                      aria-label={tx('Yanlış kasa, düzelt', 'Wrong account, correct it')} title={tx('Yanlış kasa, düzelt', 'Wrong account, correct it')}
                      className="rounded-lg p-1.5 text-gray-600 hover:bg-brand-soft hover:text-brand"><Pencil size={15} aria-hidden="true" /></button>}
                    {m.kind === 'move' && <button type="button" onClick={() => removeMove(m)}
                      aria-label={tx('Kasa hareketini sil', 'Delete cash move')} title={tx('Kasa hareketini sil', 'Delete cash move')}
                      className="rounded-lg p-1.5 text-gray-600 hover:bg-red-50 hover:text-red-700"><Trash2 size={15} aria-hidden="true" /></button>}
                  </td>}
                </tr>
              )} />
          </table>
        </div>
      )}
    </>
  )
}

function MovementAccountForm({ accountId, movement, accounts, tx, onClose, onSaved }: {
  accountId: number; movement: Movement; accounts: Account[]; tx: Tx
  onClose: () => void; onSaved: (message: string) => void
}) {
  const [target, setTarget] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const account = accounts.find(a => String(a.id) === target)
  const current = accounts.find(a => a.id === accountId)?.name ?? tx('bu hesap', 'this account')
  const opening = account?.lines.find(line => line.currency === movement.currency)?.opening_date

  async function save() {
    if (!account || account.id === accountId || saving) return
    setSaving(true)
    setError('')
    const table = movement.kind === 'payment' ? 'payments' : 'expenses'
    const { data, error } = await createClient().from(table).update({ account_id: account.id })
      .eq('id', movement.ref_id).eq('account_id', accountId).select('id').maybeSingle()
    setSaving(false)
    if (error || !data) {
      setError(error?.message ?? tx('Hareket değişmiş olabilir. Listeyi yenileyip tekrar deneyin.', 'This movement may have changed. Refresh and try again.'))
      return
    }
    onSaved(tx('Hareketin hesabı güncellendi.', 'Movement account updated.') + ' ' + account.name)
  }

  return <Modal title={tx('Yanlış kasa, düzelt', 'Wrong account, correct it')} onClose={() => { if (!saving) onClose() }}
    footer={<div className="ml-auto flex gap-2">
      <Button variant="ghost" disabled={saving} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
      <Button disabled={!account || saving} onClick={save}>{tx('Kaydet', 'Save')}</Button>
    </div>}>
    <p className="text-sm text-gray-600">{movement.description} · {money(Number(movement.amount_in) || Number(movement.amount_out), movement.currency)}</p>
    <Notice tone="amber">{tx(`Kayıt baştan yanlış hesaba girildiyse kullanın. ${current} hareketlerinden kalkar, seçtiğiniz hesapta görünür. Para gerçekten hesap değiştirdiyse virman yapın.`, `Use this if the record was entered in the wrong account. It leaves the movements of ${current} and appears in the account you choose. If the money really changed accounts, make a transfer.`)}</Notice>
    <label className="block text-xs font-semibold">{tx('Doğru hesap', 'Correct account')}
      <select value={target} onChange={e => setTarget(e.target.value)} className={`${field} mt-1 block w-full`}>
        <option value="">{tx('Seçin', 'Choose')}</option>
        {accounts.filter(a => a.id !== accountId).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
    </label>
    {opening && movement.day < opening && <Notice tone="amber">{tx('Hareket tarihi yeni hesabın açılışından önce. Kayıt o hesabın bakiyesine yansımaz.', 'The movement predates the new account opening and will be excluded from its balance.')}</Notice>}
    {error && <Notice tone="red">{error}</Notice>}
  </Modal>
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
          {[...new Set([...currencies, 'TRY', 'USD', 'EUR', 'GBP', 'AED'])].map(c => (
            <button key={c} onClick={() => { setCurrency(c); setPieces({}) }} className="px-3 py-1.5 rounded-full text-xs font-semibold"
              style={currency === c ? { background: 'var(--brand)', color: 'var(--on-brand)' } : { background: 'color-mix(in srgb, #F7F6FB var(--tm), transparent)' }}>{c}</button>
          ))}
          <button onClick={fromLast} className="ml-auto text-xs text-brand hover:underline">{tx('Son sayımdan doldur', 'Fill from last count')}</button>
        </div>
        <table className="w-full text-sm">
          <THead tint="color-mix(in srgb, #faf7f2 var(--tm), transparent)"><SortTh k="denomination" sort={noteSort} onSort={noteToggle}>{tx('Banknot', 'Note')}</SortTh><SortTh k="pieces" sort={noteSort} onSort={noteToggle} align="right">{tx('Adet', 'Pieces')}</SortTh><SortTh k="total" sort={noteSort} onSort={noteToggle} align="right">{tx('Toplam', 'Total')}</SortTh></THead>
          <PagedRows columns={3} rows={sortRows(notesList, noteSort, (d, key) => ({
              denomination: d,
              pieces: Number(pieces[d]) || 0,
              total: d * (Number(pieces[d]) || 0),
            })[key])} render={d => (
              <tr key={d} className="border-t border-hairline">
                <td className="px-3 py-1.5 font-semibold tabular">{money(d, currency, false)}</td>
                <td className="px-3 py-1.5 text-right">
                  <input inputMode="numeric" value={pieces[d] ?? ''} onChange={e => setPieces(p => ({ ...p, [d]: e.target.value.replace(/\D/g, '') }))}
                    disabled={!canSave} placeholder="0" className="w-24 px-2 py-1 rounded-lg border border-line text-right tabular" aria-label={`${d} ${currency}`} />
                </td>
                <td className="px-3 py-1.5 text-right tabular">{Number(pieces[d]) ? money(d * Number(pieces[d]), currency, false) : '—'}</td>
              </tr>
            )} />
        </table>
        <div className="rounded-xl bg-bg px-4 py-3 text-sm space-y-1">
          <p className="flex justify-between"><span>{tx('Sayılan', 'Counted')}</span><b className="tabular">{money(total, currency)}</b></p>
          <p className="flex justify-between"><span>{tx('Sistemdeki bakiye', 'System balance')}</span><b className="tabular">{money(system, currency)}</b></p>
          <p className="flex justify-between"><span>{tx('Fark', 'Difference')}</span>
            <b className="tabular" style={{ color: Math.abs(diff) < 0.005 ? 'var(--c-green)' : 'var(--c-red)' }}>{diff > 0 ? '+' : ''}{money(diff, currency)}</b></p>
        </div>
        {canSave && (
          <div className="flex flex-wrap gap-2 items-center">
            <DateInput value={date} onChange={e => setDate(e.target.value)} className={field} />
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
                    <span className="text-xs tabular" style={{ color: Math.abs(d) < 0.005 ? 'var(--c-green)' : 'var(--c-red)' }}>{Math.abs(d) < 0.005 ? tx('tutuyor', 'matches') : `${d > 0 ? '+' : ''}${money(d, h.currency)}`}</span>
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
    bank_address: acc?.bank_address ?? '', transfer_method: acc?.transfer_method ?? '',
    group_name: acc?.group_name ?? '', notes: acc?.notes ?? '', active: acc?.active ?? true,
  })
  const [originalOpenings] = useState(() => acc?.lines.filter(l => l.opening_date).map(l => ({ currency: l.currency, amount: num(l.opening_amount), date: l.opening_date! })) ?? [])
  const [openings, setOpenings] = useState(originalOpenings)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [payrollDefaults, setPayrollDefaults] = useState<{ transfer: boolean; cash: boolean } | null>(null)
  const [payrollDraft, setPayrollDraft] = useState<{ transfer: boolean; cash: boolean } | null>(null)
  const selectedPayroll = payrollDraft ?? payrollDefaults
  useEffect(() => { supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? [])) }, [supabase])
  useEffect(() => {
    if (!canEdit) return
    const controller = new AbortController()
    supabase.from('payroll_settings').select('transfer_account_id,cash_account_id').eq('id', 1)
      .abortSignal(controller.signal).single().then(({ data, error }) => {
        if (controller.signal.aborted) return
        if (error) setError(error.message)
        else setPayrollDefaults({ transfer: data.transfer_account_id === acc?.id, cash: data.cash_account_id === acc?.id })
      })
    return () => controller.abort()
  }, [acc?.id, canEdit, supabase])
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setV(s => ({ ...s, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }))

  async function save() {
    if (!v.name.trim()) return setError(tx('Hesap adını yazın.', 'Enter the account name.'))
    for (const o of openings) { const a = parseAmount(o.amount); if (a === null || Number.isNaN(a) || !o.date) return setError(tx('Açılış satırlarında tutar ve tarih gerekli.', 'Opening rows need an amount and a date.')) }
    if (new Set(openings.map(o => o.currency)).size !== openings.length) return setError(tx('Her para birimi için tek açılış satırı olabilir.', 'One opening row per currency.'))
    setSaving(true); setError('')
    const row = {
      ...v, name: v.name.trim(), entity_id: Number(v.entity_id), group_name: v.group_name.trim() || null,
      bank_name: v.bank_name.trim() || null, holder: v.holder.trim() || null, iban: v.iban.trim() || null, swift: v.swift.trim() || null,
      notes: v.notes.trim() || null, bank_address: v.bank_address.trim() || null, transfer_method: v.transfer_method.trim() || null,
    }
    const res = acc ? await supabase.from('accounts').update(row).eq('id', acc.id).select('id').single()
      : await supabase.from('accounts').insert(row).select('id').single()
    if (res.error) { setSaving(false); return setError(res.error.message) }
    const id = res.data.id
    if (openings !== originalOpenings) {
      const removed = await supabase.from('account_openings').delete().eq('account_id', id)
      if (removed.error) { setSaving(false); return setError(removed.error.message) }
      if (openings.length) {
        const { error } = await supabase.from('account_openings').insert(openings.map(o => ({ account_id: id, currency: o.currency, amount: parseAmount(o.amount), opening_date: o.date })))
        if (error) { setSaving(false); return setError(error.message) }
      }
    }
    if (selectedPayroll && payrollDefaults) {
      const transfer = selectedPayroll.transfer && v.active && v.kind === 'bank'
      const cash = selectedPayroll.cash && v.active && v.kind === 'cash'
      if (transfer !== payrollDefaults.transfer || cash !== payrollDefaults.cash) {
        const result = await supabase.rpc('set_payroll_default_account', { p_account: id, p_transfer: transfer, p_cash: cash })
        if (result.error) { setSaving(false); return setError(result.error.message) }
      }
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
        <div className="grid sm:grid-cols-2 gap-3">
          <label className={label}>{tx('Hesap adı', 'Account name')} *<input value={v.name} onChange={set('name')} className={input} /></label>
          <label className={label}>{tx('Tür', 'Type')}
            <select value={v.kind} onChange={set('kind')} className={input}>
              <option value="cash">{tx('Kasa', 'Cash')}</option><option value="bank">{tx('Banka', 'Bank')}</option>
              <option value="online">{tx('Online (Wise vb.)', 'Online (Wise etc.)')}</option><option value="personal">{tx('Şahsi', 'Personal')}</option>
            </select></label>
          <label className={label}>{tx('Şirket', 'Company')}
            <select value={v.entity_id} onChange={set('entity_id')} className={input}>{entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          <label className={label}>{tx('Ana para birimi', 'Main currency')}
            <select value={v.currency} onChange={set('currency')} className={input}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand" checked={v.active} onChange={set('active')} /> {tx('Aktif hesap', 'Active account')}</label>
        {canEdit && <div className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!selectedPayroll?.transfer && v.active && v.kind === 'bank'}
              disabled={!selectedPayroll || !v.active || v.kind !== 'bank'}
              onChange={event => setPayrollDraft({ transfer: event.target.checked, cash: false })} />
            {tx('Maaş Havale Varsayılanı', 'Default payroll transfer account')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!selectedPayroll?.cash && v.active && v.kind === 'cash'}
              disabled={!selectedPayroll || !v.active || v.kind !== 'cash'}
              onChange={event => setPayrollDraft({ transfer: false, cash: event.target.checked })} />
            {tx('Nakit Ödeme Varsayılanı', 'Default payroll cash account')}
          </label>
        </div>}
        <details className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-sm font-semibold">{tx('Banka bilgileri ve notlar', 'Bank details and notes')}</summary>
          <div className="mt-3 grid sm:grid-cols-2 gap-3">
            <label className={label}>{tx('Banka adı', 'Bank')}<input value={v.bank_name} onChange={set('bank_name')} className={input} /></label>
            <label className={label}>{tx('Hesap sahibi', 'Holder')}<input value={v.holder} onChange={set('holder')} className={input} /></label>
            <label className={`${label} sm:col-span-2`}>IBAN<input value={v.iban} onChange={set('iban')} className={`${input} tabular`} placeholder="TR00 0000 0000 0000 0000 0000 00" /></label>
            <label className={label}>SWIFT / BIC<input value={v.swift} onChange={set('swift')} className={input} /></label>
            <label className={label}>{tx('Gönderim yöntemi', 'Transfer method')}<input value={v.transfer_method} onChange={set('transfer_method')} className={input} placeholder="SEPA" /></label>
            <label className={`${label} sm:col-span-2`}>{tx('Banka adresi', 'Bank address')}<input value={v.bank_address} onChange={set('bank_address')} className={input} /></label>
            <label className={label}>{tx('Hesap grubu', 'Account group')}
              <input value={v.group_name} onChange={set('group_name')} className={input} list="account-group-options" />
              <datalist id="account-group-options"><option value={TERAPI_CASH_GROUP} /></datalist>
              <span className="mt-1 block text-xs font-normal text-gray-600">{tx('Toplam kartına dahil etmek için Terapi Cash seçin.', 'Choose Terapi Cash to include this account in its summary.')}</span>
            </label>
            <label className={`${label} sm:col-span-2`}>{tx('Not', 'Note')}<input value={v.notes} onChange={set('notes')} className={input} /></label>
          </div>
        </details>

        <details className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-sm font-semibold">{tx('Açılış bakiyeleri', 'Opening balances')} ({openings.length})</summary>
          <div className="mt-3 space-y-2">
            <button type="button" onClick={() => setOpenings(o => [...o, { currency: CURRENCIES.find(c => !o.some(x => x.currency === c)) ?? 'TRY', amount: '', date: today() }])}
              className="text-xs text-brand hover:underline">+ {tx('Satır ekle', 'Add row')}</button>
            {openings.length === 0 && <p className="text-xs text-muted">{tx('Açılış bakiyesi yok. Bakiye ilk hareketten başlar.', 'No opening balance; the balance starts with the first movement.')}</p>}
            {openings.map((o, i) => (
              <div key={i} className="flex flex-wrap gap-2 items-center">
                <select value={o.currency} onChange={e => setOpenings(l => l.map((x, j) => j === i ? { ...x, currency: e.target.value } : x))} className={`${field} bg-white`}>
                  {CURRENCIES.map(c => <option key={c}>{c}</option>)}</select>
                <input inputMode="decimal" value={o.amount} onChange={e => setOpenings(l => l.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))}
                  placeholder="0,00" className={`${field} bg-white w-36 text-right tabular`} />
                <DateInput value={o.date} onChange={e => setOpenings(l => l.map((x, j) => j === i ? { ...x, date: e.target.value } : x))} className={`${field} bg-white`} />
                <button type="button" onClick={() => setOpenings(l => l.filter((_, j) => j !== i))} className="text-xs text-red-500 hover:underline">{tx('Kaldır', 'Remove')}</button>
              </div>
            ))}
            <p className="text-[11px] text-muted">{tx('Açılış tarihinden önceki hareketler o para biriminin bakiyesine katılmaz.', 'Movements before the opening date do not count for that currency.')}</p>
          </div>
        </details>
      </fieldset>
      {error && <Notice tone="red">{error}</Notice>}
      {canEdit && <div className="flex justify-end"><Button onClick={save} disabled={saving}>{saving ? tx('Kaydediliyor…', 'Saving…') : tx('Kaydet', 'Save')}</Button></div>}
    </div>
  )
}

/* ───────────── Transfer (virman / döviz bozdurma) ───────────── */
function TransferForm({ accounts, source, tx, onClose, onSaved }: {
  accounts: Account[]; source: TransferSource | null; tx: Tx
  onClose: () => void; onSaved: (t: string) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [from, setFrom] = useState<number | null>(source?.id ?? null)
  const [fromCur, setFromCur] = useState(source?.currency ?? 'TRY')
  const [to, setTo] = useState<number | null>(null)
  const [toCur, setToCur] = useState(source?.currency ?? 'TRY')
  const [date, setDate] = useState(today())
  const [amount, setAmount] = useState(source?.amount ? num(source.amount) : '')
  const [toAmount, setToAmount] = useState('')
  const [notes, setNotes] = useState(source?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const fa = accounts.find(a => a.id === from), ta = accounts.find(a => a.id === to)
  const cross = fromCur !== toCur
  const input = `${field} w-full mt-1`
  const curOpts = (a?: Account) => [...new Set([...(a?.lines.map(l => l.currency) ?? []), ...CURRENCIES])]

  async function save() {
    if (saving) return
    setError('')
    const v = parseAmount(amount), tv = cross ? parseAmount(toAmount) : v
    if (!fa || !ta) return setError(tx('İki hesabı da seçin.', 'Choose both accounts.'))
    if (fa.id === ta.id && !cross) return setError(tx('Aynı hesap içinde ancak para birimi değişirse virman yapılır.', 'Within one account, only a currency exchange is a transfer.'))
    if (v === null || Number.isNaN(v) || v <= 0) return setError(tx('Geçerli bir tutar yazın.', 'Enter a valid amount.'))
    if (tv === null || Number.isNaN(tv) || tv <= 0) return setError(tx('Karşı tarafa geçen tutarı yazın.', 'Enter the amount received.'))
    setSaving(true)
    const { error } = await supabase.from('account_transfers').insert({
      from_account: fa.id, to_account: ta.id, from_currency: fromCur, to_currency: toCur,
      transfer_date: date, amount: v, to_amount: tv, notes: notes.trim() || null
    })
    setSaving(false)
    if (error) return setError(error.message)
    onSaved(tx(`Virman kaydedildi: ${money(v, fromCur)} ${fa.name} → ${money(tv, toCur)} ${ta.name}.`, `Transfer saved: ${money(v, fromCur)} ${fa.name} → ${money(tv, toCur)} ${ta.name}.`))
  }

  return (
    <Modal title={tx('Virman / döviz bozdurma', 'Transfer / exchange')} icon={<ArrowLeftRight size={16} color="var(--brand)" />} tint={TINT.accounts} onClose={onClose}
      footer={<div className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? '…' : tx('Kaydet', 'Save')}</Button></div>}>
      <p className="text-xs text-muted">{tx('Hesaplar arası para aktarımı ya da aynı kasada döviz bozdurma. Gelir veya gider sayılmaz.', 'Money moved between accounts, or exchanged inside one safe. Not income or expense.')}</p>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold">{tx('Çıkan hesap', 'From')}
          <select value={from ?? ''} onChange={e => { const id = Number(e.target.value) || null; setFrom(id); const a = accounts.find(x => x.id === id); if (a) setFromCur(a.lines[0]?.currency ?? a.main_currency) }} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="text-xs font-semibold">{tx('Giren hesap', 'To')}
          <select value={to ?? ''} onChange={e => { const id = Number(e.target.value) || null; setTo(id); if (id && id !== from) setToCur(fromCur) }} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="text-xs font-semibold">{tx('Çıkan para birimi / tutar', 'Currency / amount out')}
          <div className="flex gap-1 mt-1"><select value={fromCur} onChange={e => setFromCur(e.target.value)} className={field}>{curOpts(fa).map(c => <option key={c}>{c}</option>)}</select>
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} flex-1 min-w-0 text-right tabular`} /></div></label>
        <label className="text-xs font-semibold">{tx('Giren para birimi / tutar', 'Currency / amount in')}
          <div className="flex gap-1 mt-1"><select value={toCur} onChange={e => setToCur(e.target.value)} className={field}>{curOpts(ta).map(c => <option key={c}>{c}</option>)}</select>
            <input inputMode="decimal" value={cross ? toAmount : amount} disabled={!cross} onChange={e => setToAmount(e.target.value)} placeholder="0,00" className={`${field} flex-1 min-w-0 text-right tabular`} /></div></label>
        <label className="text-xs font-semibold">{tx('Tarih', 'Date')}<DateInput value={date} onChange={e => setDate(e.target.value)} className={input} /></label>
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
    <Modal title={tx('Kasa hareketi', 'Cash move')} icon={<PlusCircle size={16} color="var(--brand)" />} tint={TINT.accounts} onClose={onClose}
      footer={<div className="ml-auto flex gap-2"><Button variant="ghost" onClick={onClose} disabled={saving}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button onClick={save} disabled={saving}>{saving ? '…' : tx('Kaydet', 'Save')}</Button></div>}>
      <p className="text-xs text-muted">{tx('Tahsilat, gider ya da virman olmayan para girişi/çıkışı: ortak para koydu/aldı, sayım düzeltmesi, eski borç iadesi vb. Gelir/gider raporlarına girmez.',
        'Money in or out that is not a payment, expense or transfer: an owner deposit or withdrawal, a count correction… Not in income/expense reports.')}</p>
      <div className="flex gap-1 p-1 rounded-xl bg-bg w-fit">
        {([['in', tx('Giriş', 'In')], ['out', tx('Çıkış', 'Out')]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setDir(k)} className="px-4 py-1.5 rounded-lg text-sm font-semibold"
            style={dir === k ? { background: k === 'in' ? 'var(--c-green)' : 'var(--c-red)', color: 'var(--on-brand)' } : {}}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs font-semibold">{tx('Hesap', 'Account')}
          <select value={account ?? ''} onChange={e => { const id = Number(e.target.value) || null; setAccount(id); const x = accounts.find(y => y.id === id); if (x) setCurrency(x.lines[0]?.currency ?? x.main_currency) }} className={input}>
            <option value="">{tx('Seçin', 'Choose')}</option>{accounts.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label className="text-xs font-semibold">{tx('Para birimi / tutar', 'Currency / amount')}
          <div className="flex gap-1 mt-1"><select value={currency} onChange={e => setCurrency(e.target.value)} className={field}>{[...new Set([...(a?.lines.map(l => l.currency) ?? []), ...CURRENCIES])].map(c => <option key={c}>{c}</option>)}</select>
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0,00" className={`${field} flex-1 min-w-0 text-right tabular`} /></div></label>
        <label className="text-xs font-semibold">{tx('Tarih', 'Date')}<DateInput value={date} onChange={e => setDate(e.target.value)} className={input} /></label>
        <label className="text-xs font-semibold">{tx('Açıklama', 'Description')} *<input value={notes} onChange={e => setNotes(e.target.value)} className={input} /></label>
      </div>
      {error && <Notice tone="red">{error}</Notice>}
    </Modal>
  )
}
