'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, FileText } from 'lucide-react'
import { Card, Empty, Notice, field } from '@/components/ui'
import { useLang } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'

type Employee = { report_key: string; name: string }

export function PayrollStatements() {
  const { tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [people, setPeople] = useState<Employee[] | null>(null)
  const [person, setPerson] = useState('')
  const [error, setError] = useState('')
  const observer = useRef<ResizeObserver | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    supabase.rpc('payroll_people').abortSignal(controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (result.error) setError(result.error.message)
      else setPeople(result.data as Employee[])
    })
    return () => { controller.abort(); observer.current?.disconnect() }
  }, [supabase])

  return <>
    <Card className="mb-3 flex flex-wrap items-center gap-3 px-4 py-3">
      <FileText size={17} className="text-brand" />
      <label htmlFor="payroll-statement-person" className="text-sm">{tx('Personel', 'Employee')}</label>
      <select id="payroll-statement-person" className={`${field} min-w-52 max-w-full`} value={person} disabled={!people}
        onChange={event => setPerson(event.target.value)}>
        <option value="">{tx('Personel seçin', 'Choose an employee')}</option>
        {people?.map(employee => <option key={employee.report_key} value={employee.report_key}>{employee.name}</option>)}
      </select>
      {person && <Link href={`/rapor/maas/${person}`} target="_blank" rel="noopener"
        className="ml-auto inline-flex items-center gap-1.5 text-xs text-brand hover:underline">
        {tx('Yeni sekmede aç', 'Open in new tab')} <ArrowUpRight size={14} />
      </Link>}
    </Card>
    {error && <Notice tone="red">{error}</Notice>}
    {person ? <iframe key={person} src={`/rapor/maas/${person}?onizleme=1`}
      title={tx('Maaş bordrosu önizlemesi', 'Payroll statement preview')} className="block min-h-96 w-full border-0"
      onLoad={event => {
        observer.current?.disconnect()
        const frame = event.currentTarget
        const report = frame.contentDocument?.querySelector('main')
        if (!report) return
        const resize = () => { frame.style.height = `${Math.ceil(report.getBoundingClientRect().height) + 4}px` }
        observer.current = new ResizeObserver(resize)
        observer.current.observe(report)
        resize()
      }} /> : !error && <Card><Empty>{people ? tx('Bordroyu görmek için personel seçin.', 'Choose an employee to see their statement.')
      : tx('Personel listesi yükleniyor…', 'Loading employees…')}</Empty></Card>}
  </>
}
