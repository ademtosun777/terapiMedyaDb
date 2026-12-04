'use client'

import { useEffect, useMemo, useState } from 'react'
import { Card, Empty, Modal, Notice, THead, th } from '@/components/ui'
import { money, monthLabel } from '@/lib/format'
import { fmtDate, useLang } from '@/lib/i18n'
import { PAYROLL_PAYMENT_FIELDS, payrollComponents, payrollRemaining, type Payroll, type PayrollPayment } from '@/lib/payroll'
import { createClient } from '@/lib/supabase/client'

type HistoryPayment = PayrollPayment & { payroll_id: number }

export function PayrollEmployeeCard({ name, member, onClose }: { name: string; member: number | null; onClose: () => void }) {
  const { lang, tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [data, setData] = useState<{ rows: Payroll[]; payments: HistoryPayment[] } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      const query = supabase.from('payroll_records').select('*').order('period', { ascending: false })
      if (member == null) query.is('team_member_id', null).eq('employee_name', name)
      else query.eq('team_member_id', member)
      const { data: rows, error } = await query.abortSignal(controller.signal)
      if (controller.signal.aborted) return
      if (error) { setError(error.message); return }
      const ids = rows.map(row => row.id)
      const { data: payments, error: paymentError } = ids.length
        ? await supabase.from('payroll_payments').select('payroll_id,' + PAYROLL_PAYMENT_FIELDS).in('payroll_id', ids).abortSignal(controller.signal)
        : { data: [], error: null }
      if (controller.signal.aborted) return
      if (paymentError) { setError(paymentError.message); return }
      setData({ rows: rows as Payroll[], payments: payments as unknown as HistoryPayment[] })
    }
    void load()
    return () => controller.abort()
  }, [member, name, supabase])

  const due = new Map<string, number>()
  const months = (data?.rows ?? []).map(row => {
    const payments = data?.payments.filter(p => p.payroll_id === row.id) ?? []
    const outstanding = row.payment_method ? payrollComponents
      .filter(([component]) => component !== 'sgk')
      .reduce((sum, [component]) => sum + payrollRemaining(row, component, payments), 0) : null
    if (outstanding !== null) due.set(row.currency, (due.get(row.currency) ?? 0) + outstanding)
    return { row, outstanding, payments }
  })

  return <Modal wide title={`${name} · ${tx('Maaş Kartı', 'Payroll Card')}`} onClose={onClose}>
    <div className="rounded-xl bg-brand-soft p-3 text-sm">
      <p className="text-xs text-gray-600">{tx('Personele kalan maaş borcu', 'Outstanding salary owed')}</p>
      <p className="mt-1 font-bold">{due.size ? [...due].map(([code, amount]) => money(amount, code)).join(' · ') : '—'}</p>
    </div>
    {error && <Notice tone="red">{error}</Notice>}
    {!data && !error && <Empty>{tx('Yükleniyor…', 'Loading…')}</Empty>}
    {data?.rows.length === 0 && <Empty>{tx('Maaş kaydı yok.', 'No salary records.')}</Empty>}
    {months.length > 0 && <Card className="max-h-[55vh] overflow-auto">
      <table className="w-full min-w-[480px] text-sm">
        <THead tint="#fdf1ec">
          <th className={th}>{tx('Dönem', 'Period')}</th><th className={th}>{tx('Maaş', 'Salary')}</th>
          <th className={th}>{tx('Kalan', 'Outstanding')}</th><th className={th}>{tx('Ödeme hareketleri', 'Payment activity')}</th>
        </THead>
        <tbody>{months.map(({ row, payments, outstanding }) => <tr key={row.id} className="border-t border-hairline">
          <td className="px-3 py-2">{monthLabel(row.period, lang)}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular">{money(row.amount, row.currency)}</td>
          <td className="whitespace-nowrap px-3 py-2 tabular">{outstanding === null ? '—' : money(outstanding, row.currency)}</td>
          <td className="px-3 py-2 text-xs">{payments.length ? payments.map(payment => (
            <p key={payment.id}>{fmtDate(payment.expense.expense_date, lang)} · {payment.expense.account?.name ?? '—'} · {money(payment.expense.amount, payment.expense.currency)}</p>
          )) : row.payment_method ? tx('Ödeme kaydı yok', 'No payment recorded') : tx('Arşiv · ödeme bilgisi yok', 'Archive · payment details unavailable')}</td>
        </tr>)}</tbody>
      </table>
    </Card>}
  </Modal>
}
