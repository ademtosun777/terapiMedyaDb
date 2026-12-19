'use client'

import { PagedRows } from '@/components/Pager'
import { FilterSelect } from '@/components/FilterSelect'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ListChecks, Pencil, Plus, Trash2, UsersRound } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useMe } from '@/lib/me'
import { useLang } from '@/lib/i18n'
import { TINT, num, parseAmount } from '@/lib/format'
import { Badge, Button, Card, Empty, Notice, PageHeader, THead, field, th } from '@/components/ui'

// Tanımlar (admin panel): every pick-list the app uses, editable in one place.
// A value in use cannot be deleted (the database refuses it); make it passive instead,
// then it no longer shows in forms but old records keep it.

type ListKey = 'customer_source' | 'sector' | 'country' | 'city' | 'department' | 'expense_type' | 'expense_category' | 'services'
type Row = { id: number; name: string; name_en: string | null; parent_id: number | null; sort_order: number; active: boolean; used: number
  kind?: 'fixed' | 'ads'; default_tax_rate?: number | null }

const LISTS: { key: ListKey; tr: string; en: string; parent?: ListKey; hint?: [string, string] }[] = [
  { key: 'customer_source', tr: 'Müşteri kaynakları', en: 'Customer sources', hint: ['Müşteri nereden geldi (kartta ve listede filtre).', 'Where the customer came from (card and list filter).'] },
  { key: 'services', tr: 'Hizmetler (sipariş türleri)', en: 'Services (order types)', hint: ['Siparişlerde ve aboneliklerde seçilen hizmetler.', 'Services chosen on orders and subscriptions.'] },
  { key: 'expense_type', tr: 'Gider türleri', en: 'Expense types' },
  { key: 'expense_category', tr: 'Gider kategorileri', en: 'Expense categories', parent: 'expense_type' },
  { key: 'sector', tr: 'Sektörler', en: 'Sectors' },
  { key: 'country', tr: 'Ülkeler', en: 'Countries' },
  { key: 'city', tr: 'Şehirler', en: 'Cities', parent: 'country' },
  { key: 'department', tr: 'Departmanlar', en: 'Departments' },
]

export default function DefinitionsPage() {
  const { sort: definitionSort, toggle: definitionToggle } = useSort<'name' | 'parent' | 'kind' | 'vat' | 'order' | 'used' | 'status'>({ key: 'order', dir: 'asc' })
  const supabase = useMemo(() => createClient(), [])
  const { me } = useMe()
  const admin = me?.role === 'admin'
  const { tx } = useLang()
  const [list, setList] = useState<ListKey>('customer_source')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [parents, setParents] = useState<{ id: number; name: string }[]>([])
  const [parentFilter, setParentFilter] = useState<number | ''>('')
  const [edit, setEdit] = useState<Partial<Row> & { tax?: string } | null>(null)
  const [q, setQ] = useState('')
  const [reload, setReload] = useState(0)
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null)
  const meta = LISTS.find(l => l.key === list)!

  useEffect(() => {
    let live = true
    const load = list === 'services'
      ? Promise.all([supabase.from('services').select('id, name, name_en, kind, default_tax_rate, active').order('name'), supabase.rpc('service_usage')])
        .then(([a, b]) => (a.data ?? []).map(r => ({ ...r, parent_id: null, sort_order: 0,
          used: Number((b.data as { id: number; used: number }[] ?? []).find(u => u.id === r.id)?.used ?? 0) })) as Row[])
      : Promise.all([supabase.from('lookups').select('id, name, name_en, parent_id, sort_order, active').eq('type', list).order('sort_order').order('name'), supabase.rpc('lookup_usage')])
        .then(([a, b]) => {
          const used = new Map((b.data as { id: number; used: number }[] ?? []).map(u => [u.id, Number(u.used)]))
          return (a.data ?? []).map(r => ({ ...r, used: used.get(r.id) ?? 0 })) as Row[]
        })
    load.then(r => { if (live) setRows(r) })
    if (meta.parent) supabase.from('lookups').select('id, name').eq('type', meta.parent).order('name').then(({ data }) => { if (live) setParents(data ?? []) })
    return () => { live = false }
  }, [supabase, list, reload, meta.parent])

  function choose(k: ListKey) { setRows(null); setEdit(null); setQ(''); setParentFilter(''); setMessage(null); setList(k) }

  async function save() {
    if (!edit?.name?.trim()) return setMessage({ tone: 'red', text: tx('Adı yazın.', 'Enter a name.') })
    if (meta.parent && !edit.parent_id) return setMessage({ tone: 'red', text: tx('Üst değeri seçin.', 'Choose the parent.') })
    let res
    if (list === 'services') {
      const tax = edit.tax?.trim() ? parseAmount(edit.tax) : null
      if (tax !== null && (Number.isNaN(tax) || tax < 0 || tax > 100)) return setMessage({ tone: 'red', text: tx('KDV oranı 0–100 arası olmalı.', 'VAT rate must be 0–100.') })
      const row = { name: edit.name.trim(), name_en: edit.name_en?.trim() || null, kind: edit.kind ?? 'fixed', default_tax_rate: tax === null ? null : tax / 100, active: edit.active ?? true }
      res = edit.id ? await supabase.from('services').update(row).eq('id', edit.id) : await supabase.from('services').insert(row)
    } else {
      const row = { type: list, name: edit.name.trim(), name_en: edit.name_en?.trim() || null, parent_id: edit.parent_id ?? null,
        sort_order: Number(edit.sort_order) || 0, active: edit.active ?? true }
      res = edit.id ? await supabase.from('lookups').update(row).eq('id', edit.id) : await supabase.from('lookups').insert(row)
    }
    if (res.error) return setMessage({ tone: 'red', text: res.error.message })
    setMessage({ tone: 'green', text: edit.id ? tx(`“${edit.name.trim()}” güncellendi.`, `“${edit.name.trim()}” updated.`) : tx(`“${edit.name.trim()}” eklendi.`, `“${edit.name.trim()}” added.`) })
    setEdit(null); setReload(r => r + 1)
  }

  async function toggle(r: Row) {
    const { error } = await supabase.from(list === 'services' ? 'services' : 'lookups').update({ active: !r.active }).eq('id', r.id)
    if (error) return setMessage({ tone: 'red', text: error.message })
    setRows(rs => rs?.map(x => x.id === r.id ? { ...x, active: !r.active } : x) ?? null)
  }

  async function remove(r: Row) {
    if (!confirm(tx(`“${r.name}” silinsin mi?`, `Delete “${r.name}”?`))) return
    const { error } = await supabase.from(list === 'services' ? 'services' : 'lookups').delete().eq('id', r.id)
    if (error) return setMessage({ tone: 'red', text: error.message.includes('foreign key') ? tx('Bu değer kullanılıyor; silinemez, pasif yapın.', 'This value is in use; make it passive instead.') : error.message })
    setMessage({ tone: 'green', text: tx(`“${r.name}” silindi.`, `“${r.name}” deleted.`) }); setReload(x => x + 1)
  }

  const shown = (rows ?? []).filter(r => (!q || r.name.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr')))
    && (parentFilter === '' || r.parent_id === parentFilter))
  const parentName = (id: number | null) => parents.find(p => p.id === id)?.name ?? '—'

  return (
    <>
      <PageHeader title="Admin"
        subtitle={tx('Uygulamadaki seçim listeleri. Kullanılan bir değer silinemez; pasif yapılırsa formlarda görünmez, eski kayıtlarda kalır.',
          'The pick-lists of the app. A value in use cannot be deleted; made passive it is hidden in forms but stays on old records.')}>
        <Link href="/kullanicilar" className="px-4 py-2 rounded-xl text-sm font-semibold bg-white border border-line hover:bg-bg inline-flex items-center gap-1.5"><UsersRound size={15} /> {tx('Kullanıcılar ve roller', 'Users and roles')}</Link>
      </PageHeader>

      <div className="grid lg:grid-cols-[240px_1fr] gap-4 items-start">
        <div className="bg-white rounded-2xl border border-line p-2 space-y-0.5">
          {LISTS.map(l => (
            <button key={l.key} onClick={() => choose(l.key)} className="w-full text-left px-3 py-2 rounded-xl text-sm font-semibold"
              style={list === l.key ? { background: TINT.definitions, color: 'var(--brand)' } : {}}>{tx(l.tr, l.en)}</button>
          ))}
        </div>

        <Card className="overflow-x-auto" tint={TINT.definitions} icon={<ListChecks size={16} color="var(--brand)" />}
          title={<span>{tx(meta.tr, meta.en)} {rows && <span className="font-normal text-muted">({rows.length})</span>}</span>}
          action={!edit && <button onClick={() => { setMessage(null); setEdit({ active: true, kind: 'fixed', parent_id: parentFilter === '' ? null : parentFilter, sort_order: (rows?.length ?? 0) + 1 }) }}
            className="flex items-center gap-1 text-xs text-brand hover:underline"><Plus size={13} /> {tx('Yeni değer', 'New value')}</button>}>
          {meta.hint && <p className="px-4 pt-3 text-xs text-muted">{tx(...meta.hint)}</p>}
          <div className="flex flex-wrap gap-2 px-4 py-3">
            <input type="search" autoComplete="off" value={q} onChange={e => setQ(e.target.value)} placeholder={tx('Ara…', 'Search…')} className={`${field} w-56`} />
            {meta.parent && (
              <FilterSelect value={parentFilter} onChange={value => setParentFilter(value ? Number(value) : '')} className={field}>
                <option value="">{tx('Tümü', 'All')}</option>{parents.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </FilterSelect>
            )}
          </div>
          {message && <div className="px-4 pb-3"><Notice tone={message.tone}>{message.text}</Notice></div>}

          {edit && (
            <div className="mx-4 mb-3 rounded-xl bg-bg p-3 flex flex-wrap gap-2 items-end">
              <label className="text-xs font-semibold">{tx('Ad', 'Name')} *<input autoFocus value={edit.name ?? ''} onChange={e => setEdit({ ...edit, name: e.target.value })} className={`${field} w-full mt-1 bg-white min-w-56`} /></label>
              {<label className="text-xs font-semibold">{tx('İngilizce ad', 'English name')}<input value={edit.name_en ?? ''} onChange={e => setEdit({ ...edit, name_en: e.target.value })} className={`${field} w-full mt-1 bg-white`} /></label>}
              {meta.parent && <label className="text-xs font-semibold">{tx('Üst değer', 'Parent')} *
                <select value={edit.parent_id ?? ''} onChange={e => setEdit({ ...edit, parent_id: Number(e.target.value) || null })} className={`${field} w-full mt-1 bg-white`}>
                  <option value="">—</option>{parents.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
              {list === 'services' && <>
                <label className="text-xs font-semibold">{tx('Tür', 'Kind')}
                  <select value={edit.kind} onChange={e => setEdit({ ...edit, kind: e.target.value as 'fixed' | 'ads' })} className={`${field} w-full mt-1 bg-white`}>
                    <option value="fixed">{tx('Sabit ücret', 'Fixed fee')}</option><option value="ads">{tx('Reklam yönetimi', 'Ad management')}</option></select></label>
                <label className="text-xs font-semibold">{tx('Varsayılan KDV %', 'Default VAT %')}<input inputMode="decimal" value={edit.tax ?? ''} onChange={e => setEdit({ ...edit, tax: e.target.value })} placeholder="20" className={`${field} w-24 mt-1 bg-white text-right`} /></label>
              </>}
              {list !== 'services' && <label className="text-xs font-semibold">{tx('Sıra', 'Order')}<input inputMode="numeric" value={edit.sort_order ?? 0} onChange={e => setEdit({ ...edit, sort_order: Number(e.target.value.replace(/\D/g, '')) })} className={`${field} w-20 mt-1 bg-white text-right`} /></label>}
              <label className="flex items-center gap-1.5 text-sm pb-2"><input type="checkbox" checked={edit.active ?? true} onChange={e => setEdit({ ...edit, active: e.target.checked })} /> {tx('Aktif', 'Active')}</label>
              <div className="ml-auto flex gap-2"><Button variant="ghost" onClick={() => setEdit(null)}>{tx('Vazgeç', 'Cancel')}</Button><Button onClick={save}>{tx('Kaydet', 'Save')}</Button></div>
            </div>
          )}

          {rows === null ? <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty> : shown.length === 0 ? <Empty>{tx('Kayıt yok.', 'Nothing here.')}</Empty> : (
            <table className="w-full text-sm">
              <THead tint="color-mix(in srgb, #faf7f2 var(--tm), transparent)">
                <SortTh k="name" sort={definitionSort} onSort={definitionToggle} firstDir="asc">{tx('Ad', 'Name')}</SortTh>
                {meta.parent && <SortTh k="parent" sort={definitionSort} onSort={definitionToggle} firstDir="asc">{tx('Üst değer', 'Parent')}</SortTh>}
                {list === 'services' ? <><SortTh k="kind" sort={definitionSort} onSort={definitionToggle} firstDir="asc">{tx('Tür', 'Kind')}</SortTh><SortTh k="vat" sort={definitionSort} onSort={definitionToggle} align="right">{tx('KDV', 'VAT')}</SortTh></> : <SortTh k="order" sort={definitionSort} onSort={definitionToggle} align="right" firstDir="asc">{tx('Sıra', 'Order')}</SortTh>}
                <SortTh k="used" sort={definitionSort} onSort={definitionToggle} align="right">{tx('Kullanım', 'Used')}</SortTh><SortTh k="status" sort={definitionSort} onSort={definitionToggle}>{tx('Durum', 'Status')}</SortTh><th className={th} />
              </THead>
              <PagedRows columns={(meta.parent ? 1 : 0) + (list === 'services' ? 6 : 5)} rows={sortRows(shown, definitionSort, (r, key) => ({
                name: r.name,
                parent: parents.find(p => p.id === r.parent_id)?.name,
                kind: r.kind,
                vat: r.default_tax_rate,
                order: r.sort_order,
                used: r.used,
                status: Number(r.active),
              })[key])} render={r => (
                  <tr key={r.id} className={`border-t border-hairline ${r.active ? '' : 'opacity-60'}`}>
                    <td className="px-3 py-2"><p className="font-semibold">{r.name}</p>{r.name_en && <p className="text-xs text-muted">{r.name_en}</p>}</td>
                    {meta.parent && <td className="px-3 py-2 text-xs">{parentName(r.parent_id)}</td>}
                    {list === 'services' ? <>
                      <td className="px-3 py-2 text-xs">{r.kind === 'ads' ? tx('Reklam yönetimi', 'Ad management') : tx('Sabit ücret', 'Fixed fee')}</td>
                      <td className="px-3 py-2 text-right text-xs tabular">{r.default_tax_rate == null ? '—' : `%${num(Number(r.default_tax_rate) * 100).replace(/,00$/, '')}`}</td>
                    </> : <td className="px-3 py-2 text-right text-xs tabular">{r.sort_order}</td>}
                    <td className="px-3 py-2 text-right text-xs tabular">{r.used || '—'}</td>
                    <td className="px-3 py-2">
                      <button onClick={() => toggle(r)} title={tx('Aktif / pasif yap', 'Toggle active')}>
                        {r.active ? <Badge tone="green">{tx('Aktif', 'Active')}</Badge> : <Badge>{tx('Pasif', 'Passive')}</Badge>}</button>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button onClick={() => { setMessage(null); setEdit({ ...r, tax: r.default_tax_rate == null ? '' : num(Number(r.default_tax_rate) * 100).replace(/,00$/, '') }) }}
                        aria-label={tx('Düzenle', 'Edit')} className="p-1.5 rounded-lg text-muted hover:text-brand hover:bg-brand-soft"><Pencil size={14} /></button>
                      {admin && r.used === 0 && <button onClick={() => remove(r)} aria-label={tx('Sil', 'Delete')}
                        className="p-1.5 rounded-lg text-muted hover:text-red-500 hover:bg-red-50"><Trash2 size={14} /></button>}
                    </td>
                  </tr>
                )} />
            </table>
          )}
        </Card>
      </div>
    </>
  )
}
