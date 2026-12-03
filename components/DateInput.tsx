'use client'

import { useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { formatCalendarDate, useLang } from '@/lib/i18n'

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'value'> & {
  value: string; onChange: React.ChangeEventHandler<HTMLInputElement>
}

export function DateInput({ value, onChange, min, max, className, disabled, required, ...props }: Props) {
  const { tx } = useLang()
  const picker = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const shown = formatCalendarDate(value)

  function commit(text: string) {
    const input = picker.current
    if (!input) return
    const parts = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(text.trim())
    const iso = parts ? parts[3] + '-' + parts[2].padStart(2, '0') + '-' + parts[1].padStart(2, '0') : ''
    if (text.trim() && !iso) return
    input.value = iso
    if (input.value === iso && input.validity.valid && iso !== value) {
      onChange({ target: input, currentTarget: input } as React.ChangeEvent<HTMLInputElement>)
    }
    input.value = value
  }

  return <span className={`relative inline-flex min-w-0 items-center focus-within:border-brand ${className ?? ''}`}>
    <input {...props} type="text" inputMode="numeric" placeholder={tx('GG.AA.YYYY', 'DD.MM.YYYY')} autoComplete="off" disabled={disabled} required={required}
      className="w-full min-w-0 bg-transparent pr-6 tabular outline-none" value={draft ?? shown}
      onChange={event => { setDraft(event.target.value); commit(event.target.value) }}
      onBlur={() => setDraft(null)} />
    <span className="absolute inset-y-0 right-2 flex w-5 items-center justify-center text-gray-600">
      <CalendarDays size={14} aria-hidden="true" />
      <input ref={picker} type="date" aria-label={tx('Takvimden tarih seç', 'Choose date from calendar')}
        disabled={disabled} required={required} min={min} max={max} value={value}
        className="absolute inset-0 size-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer"
        onClick={event => { try { event.currentTarget.showPicker?.() } catch { /* native picker fallback */ } }}
        onChange={event => { setDraft(null); onChange(event) }} />
    </span>
  </span>
}
