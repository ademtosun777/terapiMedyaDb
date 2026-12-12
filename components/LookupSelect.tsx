'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useLang } from '@/lib/i18n'
import { field } from '@/components/ui'

export type Lookup = { id: number; name: string; parent_id: number | null }

/**
 * Select from a lookup list (sector, country, city…) with "+ new" at the end, which adds the
 * value to the lookups table right away. parentId is required for cities (their country).
 */
export function LookupSelect({ type, options, value, onChange, parentId, disabled, onAdded }: {
  type: 'sector' | 'country' | 'city'
  options: Lookup[]
  value: number | null
  onChange: (id: number | null) => void
  parentId?: number | null
  disabled?: boolean
  onAdded: (row: Lookup) => void
}) {
  const { tx, tn } = useLang()
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState('')

  async function add() {
    const name = text.trim()
    if (!name) return
    const existing = options.find(o => o.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))
    if (existing) { onChange(existing.id); setAdding(false); setText(''); return }
    const { data, error } = await createClient().from('lookups')
      .insert({ type, name, parent_id: type === 'city' ? parentId : null }).select('id, name, parent_id').single()
    if (error) return setError(error.message)
    onAdded(data as Lookup)
    onChange((data as Lookup).id)
    setAdding(false); setText(''); setError('')
  }

  if (adding) {
    return (
      <div className="mt-1">
        <div className="flex gap-1">
          <input autoFocus value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
            className={`${field} flex-1 min-w-0`} placeholder={tx('Yeni değer', 'New value')} />
          <button type="button" onClick={add} className="px-3 rounded-xl text-xs font-semibold bg-brand text-white">{tx('Ekle', 'Add')}</button>
          <button type="button" onClick={() => { setAdding(false); setText('') }} className="px-2 text-xs text-muted">×</button>
        </div>
        {error && <p className="text-[11px] text-red-500 mt-1">{error}</p>}
      </div>
    )
  }
  return (
    <select value={value ?? ''} disabled={disabled}
      onChange={e => e.target.value === '__new' ? setAdding(true) : onChange(e.target.value ? Number(e.target.value) : null)}
      className={`${field} w-full mt-1`}>
      <option value="">—</option>
      {options.map(o => <option key={o.id} value={o.id}>{tn(o.name)}</option>)}
      <option value="__new">{tx('+ Yeni ekle…', '+ Add new…')}</option>
    </select>
  )
}
