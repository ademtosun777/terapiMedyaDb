'use client'

import { SortTh, sortRows, useSort } from '@/components/SortTh'
import { FilterSelect } from '@/components/FilterSelect'

import { useEffect, useMemo, useState } from 'react'
import { Plus, Search, Pencil, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { canFinance, useMe } from '@/lib/me'
import { fmtDate, useLang } from '@/lib/i18n'
import { TINT, money } from '@/lib/format'
import { Badge, Button, Card, Empty, Notice, PageHeader, SummaryStrip, THead, field, th } from '@/components/ui'
import { DateRangeFilter, defaultRange, rangeDates } from '@/components/DateRange'
import { DEFAULT_PAGE_SIZE, Pager } from '@/components/Pager'
import { ExpenseForm, type ExpenseRow } from '@/components/ExpenseForm'

export default function ExpensesPage() {
  const { sort: expenseSort, toggle: expenseToggle } = useSort<'id' | 'date' | 'type' | 'account' | 'person' | 'notes' | 'amount' | 'tryAmount'>({ key: 'date', dir: 'desc' })
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const finance = canFinance(me?.role)
  const { lang, tx, tn } = useLang()

  const [range, setRange] = useState(() => defaultRange())
  const [page, setPage] = useState(0)
  const { from, to } = rangeDates(range)
  const [entity, setEntity] = useState('')
  const [type, setType] = useState('')
  const [account, setAccount] = useState('')
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<ExpenseRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [types, setTypes] = useState<{ id: number; name: string }[]>([])
  const [accounts, setAccounts] = useState<{ id: number; name: string }[]>([])
  const [editing, setEditing] = useState<ExpenseRow | 'new' | null>(null)
  const [message, setMessage] = useState('')
  async function removeExpense(r: ExpenseRow) {
    if (!window.confirm(tx(`#${r.legacy_id ?? r.id} · ${r.category} · ${money(r.amount, r.currency)} gideri silinsin mi? Bu işlem geri alınamaz; tutar hesaba geri döner.`,
      `Delete expense #${r.legacy_id ?? r.id} · ${r.category} · ${money(r.amount, r.currency)}? This cannot be undone; the amount returns to the account.`))) return
    setMessage(''); setError('')
    const { data, error } = await supabase.from('expenses').delete().eq('id', r.id).select('id')
    if (error) { setError(error.message); return }
    if (!data?.length) { setError(tx('Silinemedi: bu işlem için yetkiniz yok.', 'Not deleted: you are not allowed to do this.')); return }
    setMessage(tx('Gider silindi.', 'Expense deleted.')); setLoading(true); setReload(x => x + 1)
  }
  const [reload, setReload] = useState(0)

  useEffect(() => {
    supabase.from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
    supabase.from('lookups').select('id, name').eq('type', 'expense_type').order('sort_order').order('name').then(({ data }) => setTypes(data ?? []))
    supabase.from('accounts').select('id, name').order('id').then(({ data }) => setAccounts(data ?? []))
  }, [supabase])

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    let live = true
    async function load() {
      const expenses: ExpenseRow[] = []
      const batchSize = 500
      for (let offset = 0; live; offset += batchSize) {
        const { data, error } = await supabase.rpc('expenses_search_range', {
          p_from: from, p_to: to, p_entity: entity ? Number(entity) : null, p_type: type ? Number(type) : null,
          p_account: account ? Number(account) : null, p_q: query || null,
        }).range(offset, offset + batchSize - 1)
        if (!live) return
        if (error) {
          setError(error.message)
          setRows([])
          setLoading(false)
          return
        }
        expenses.push(...(data as ExpenseRow[]))
        if (data.length < batchSize) break
      }
      setError('')
      setRows(expenses)
      setPage(0)
      setLoading(false)
    }
    void load()
    return () => { live = false }
  }, [supabase, from, to, entity, type, account, query, reload])

  const sortBy: typeof expenseToggle = key => { setPage(0); expenseToggle(key) }
  const totalTry = rows.reduce((s, r) => s + Number(r.amount_try), 0)
  const byType = Object.entries(rows.reduce<Record<string, number>>((t, r) => {
    t[r.type] = (t[r.type] ?? 0) + Number(r.amount_try); return t
  }, {})).sort((a, b) => b[1] - a[1])
  const change = (fn: () => void) => { setLoading(true); fn() }

  return (
    <>
      <PageHeader title={tx('Giderler', 'Expenses')}
        subtitle={tx('Maaş, vergi, kira ve diğer şirket giderleri. Tutarlar TL karşılığıyla toplanır.', 'Salaries, taxes, rent and other company expenses, totalled in TRY.')}
        filter={<DateRangeFilter value={range} onChange={r => {
        const next = rangeDates(r)
        if (from !== next.from || to !== next.to) setLoading(true)
        setRange(r)
      }} />}>
        {finance && <Button onClick={() => { setMessage(''); setEditing('new') }}><span className="inline-flex items-center gap-1.5"><Plus size={15} /> {tx('Gider ekle', 'Add expense')}</span></Button>}
      </PageHeader>

      {message && <div className="mb-3"><Notice tone="green">{message}</Notice></div>}
      {error && <div className="mb-3"><Notice tone="red">{error}</Notice></div>}

      <SummaryStrip tint={TINT.expenses} title={tx('Gider Türlerine Göre', 'By Expense Type')}
        primary={{ label: tx('Toplam gider (TL)', 'Total expenses (TRY)'), value: money(totalTry, 'TRY', false), hint: tx(`${rows.length} kayıt`, `${rows.length} records`) }}
        items={byType.slice(0, 4).map(([label, value]) => ({ label, value: money(value, 'TRY', false) }))} />

      <div className="bg-white rounded-2xl px-4 py-3 mb-3 flex flex-wrap items-center gap-2 border border-line">
        <div className="relative flex-1 min-w-52">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input type="search" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} placeholder={tx('Not, kalem veya kişi ara', 'Search note, item or person')} className={`${field} w-full pl-9`} />
        </div>
        <FilterSelect value={type} onChange={value => change(() => setType(value))} className={field} aria-label={tx('Gider türü', 'Expense type')}>
          <option value="">{tx('Tüm türler', 'All types')}</option>
          {types.map(t => <option key={t.id} value={t.id}>{tn(t.name)}</option>)}
        </FilterSelect>
        <FilterSelect value={account} onChange={value => change(() => setAccount(value))} className={field} aria-label={tx('Hesap', 'Account')}>
          <option value="">{tx('Tüm hesaplar', 'All accounts')}</option>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </FilterSelect>
        <FilterSelect value={entity} onChange={value => change(() => setEntity(value))} className={field} aria-label={tx('Şirket', 'Company')}>
          <option value="">{tx('Tüm şirketler', 'All companies')}</option>
          {entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
        </FilterSelect>
      </div>

      <Card className="overflow-x-auto">
        {loading ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : rows.length === 0 ? <Empty>{tx('Bu tarih aralığında gider yok.', 'No expenses in this date range.')}</Empty> : (
          <table className="w-full text-sm min-w-[860px]">
            <THead tint={TINT.expenses}>
              <SortTh k="id" sort={expenseSort} onSort={expenseToggle}>{tx('ID', 'ID')}</SortTh>
              <SortTh k="date" sort={expenseSort} onSort={sortBy}>{tx('Tarih', 'Date')}</SortTh>
              <SortTh k="type" sort={expenseSort} onSort={expenseToggle} firstDir="asc">{tx('Tür / kalem', 'Type / item')}</SortTh>
              <SortTh k="account" sort={expenseSort} onSort={expenseToggle} firstDir="asc">{tx('Hesap', 'Account')}</SortTh>
              <SortTh k="person" sort={expenseSort} onSort={expenseToggle} firstDir="asc">{tx('Kişi', 'Person')}</SortTh>
              <SortTh k="notes" sort={expenseSort} onSort={expenseToggle} firstDir="asc">{tx('Not', 'Note')}</SortTh>
              <SortTh k="amount" sort={expenseSort} onSort={expenseToggle} align="right">{tx('Tutar', 'Amount')}</SortTh>
              <SortTh k="tryAmount" sort={expenseSort} onSort={expenseToggle} align="right">{tx('TL karşılığı', 'TRY value')}</SortTh>
              {finance && <th className={th} />}
            </THead>
            <tbody>
              {sortRows(rows, expenseSort, (r, key) => ({
                id: r.legacy_id,
                date: r.expense_date,
                type: [r.type, r.category].filter(Boolean).join(" ? "),
                account: r.account,
                person: r.team_member,
                notes: r.notes,
                amount: Number(r.amount),
                tryAmount: Number(r.amount_try),
              })[key]).slice(page * DEFAULT_PAGE_SIZE, (page + 1) * DEFAULT_PAGE_SIZE).map(r => (
                <tr key={r.id} className="border-t border-hairline hover:bg-bg">
                  <td className="px-3 py-2 text-xs tabular text-muted whitespace-nowrap">#{r.legacy_id}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{fmtDate(r.expense_date, lang)}</td>
                  <td className="px-3 py-2">
                    <p className="font-semibold">{tn(r.category)}</p>
                    <p className="text-xs text-muted">{tn(r.type)}</p>
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.account ?? (r.is_legacy ? <Badge>{tx('eski kayıt', 'old record')}</Badge> : '—')}
                    {r.entity_id === 2 && <p className="text-[11px] text-muted">{r.entity}</p>}
                  </td>
                  <td className="px-3 py-2 text-xs">{r.team_member ?? '—'}</td>
                  <td className="px-3 py-2 text-xs text-muted max-w-64 truncate" title={r.notes ?? ''}>{r.notes}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap font-semibold" style={{ color: 'var(--c-red)' }}>{money(r.amount, r.currency)}</td>
                  <td className="px-3 py-2 text-right tabular whitespace-nowrap text-xs">{r.currency === 'TRY' ? '' : money(r.amount_try)}</td>
                  {finance && (
                    <td className="px-2 py-2 text-right">
                      <button onClick={() => { setMessage(''); setEditing(r) }} aria-label={tx('Düzenle', 'Edit')} title={tx('Düzenle', 'Edit')}
                        className="p-1.5 rounded-lg hover:bg-brand-soft text-muted hover:text-brand"><Pencil size={15} /></button>
                      {me?.role === 'admin' && <button onClick={() => void removeExpense(r)} aria-label={tx('Sil', 'Delete')} title={tx('Sil', 'Delete')}
                        className="p-1.5 rounded-lg hover:bg-red-50 text-muted hover:text-red-600"><Trash2 size={15} /></button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line font-semibold">
                <td className="px-3 py-2.5" colSpan={7}>{tx(`${rows.length} gider`, `${rows.length} expenses`)}</td>
                <td className="px-3 py-2.5 text-right tabular" style={{ color: 'var(--c-red)' }}>{money(totalTry)}</td>
                {finance && <td />}
              </tr>
            </tfoot>
          </table>
        )}
        {!loading && <Pager page={page} size={DEFAULT_PAGE_SIZE} total={rows.length} onPage={setPage} />}
      </Card>

      {editing && (
        <ExpenseForm expense={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={text => { setEditing(null); setMessage(text); setLoading(true); setReload(r => r + 1) }} />
      )}
    </>
  )
}
