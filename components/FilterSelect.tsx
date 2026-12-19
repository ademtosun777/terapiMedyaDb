'use client'

import { Children, isValidElement, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

type Option = { value: string; label: string; disabled?: boolean }

function text(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join('')
  if (isValidElement<{ children?: React.ReactNode }>(node)) return text(node.props.children)
  return ''
}

function collect(children: React.ReactNode, out: Option[] = []) {
  Children.forEach(children, child => {
    if (!isValidElement<{ value?: string | number; children?: React.ReactNode; disabled?: boolean }>(child)) return
    if (child.type === 'option') {
      const label = text(child.props.children)
      out.push({ value: child.props.value === undefined ? label : String(child.props.value), label, disabled: child.props.disabled })
    } else collect(child.props.children, out)
  })
  return out
}

const fold = (value: string) => value.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Drop-in replacement for a filter <select>: same <option> children, but you can type to search. */
export function FilterSelect({ value, onChange, children, className = '', disabled, ...rest }: {
  value: string | number; onChange: (value: string) => void; children: React.ReactNode
  className?: string; disabled?: boolean; 'aria-label'?: string; title?: string
}) {
  const options = useMemo(() => collect(children), [children])
  const current = options.find(option => option.value === String(value))
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useId()
  const needle = fold(query.trim())
  const shown = options.filter(option => !needle || fold(option.label).includes(needle))

  function choose(option: Option | undefined) {
    if (!option || option.disabled) return
    onChange(option.value)
    setOpen(false)
    setQuery('')
    input.current?.blur()
  }

  return <div className={`relative inline-block ${className.split(' ').filter(c => /^(min-w|max-w|w-|flex-|basis-)/.test(c)).join(' ')}`}>
    <input ref={input} role="combobox" aria-expanded={open} aria-controls={list} aria-autocomplete="list" disabled={disabled}
      {...rest} autoComplete="off"
      className={`${className} w-full cursor-pointer pr-8 text-ellipsis focus:cursor-text`}
      value={open ? query : current?.label ?? ''} placeholder={open ? current?.label ?? '' : ''}
      onFocus={() => { setOpen(true); setQuery(''); setActive(Math.max(0, options.indexOf(current as Option))) }}
      onBlur={() => setTimeout(() => setOpen(false), 120)}
      onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true) }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(index => Math.min(shown.length - 1, index + 1)) }
        else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(0, index - 1)) }
        else if (event.key === 'Enter') { event.preventDefault(); choose(shown[active]) }
        else if (event.key === 'Escape') { setOpen(false); setQuery(''); input.current?.blur() }
      }} />
    <ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted" />
    {open && <ul id={list} role="listbox" className="absolute left-0 top-full z-40 mt-1 max-h-72 min-w-full overflow-y-auto rounded-xl border border-line bg-white p-1 text-sm shadow-lg">
      {shown.length === 0 && <li className="px-3 py-2 text-muted">—</li>}
      {shown.map((option, index) => <li key={option.value + index} role="option" aria-selected={option.value === String(value)}
        onMouseDown={event => { event.preventDefault(); choose(option) }} onMouseEnter={() => setActive(index)}
        className={`cursor-pointer whitespace-nowrap rounded-lg px-3 py-1.5 ${option.disabled ? 'opacity-40' : ''} ${index === active ? 'bg-brand-soft' : ''} ${option.value === String(value) ? 'font-semibold' : ''}`}>
        {option.label}
      </li>)}
    </ul>}
  </div>
}
