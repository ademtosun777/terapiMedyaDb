import { notFound } from 'next/navigation'
import { PayrollEmployeeCard } from '@/components/PayrollEmployeeCard'
import { PAYROLL_PAYMENT_FIELDS, type Payroll, type PayrollPayment } from '@/lib/payroll'
import { supabaseServer } from '@/lib/supabase/server'

export default async function PayrollReportPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ onizleme?: string }>
}) {
  const [{ id }, { onizleme }] = await Promise.all([params, searchParams])
  const key = /^(ekip|arsiv)-([1-9][0-9]*)$/.exec(id)
  if (!key) notFound()
  const supabase = await supabaseServer()
  const { data: user } = await supabase.auth.getUser()
  if (!user.user) notFound()
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.user.id).maybeSingle()
  if (profile?.role !== 'admin' && profile?.role !== 'muhasebe') notFound()

  const query = supabase.from('payroll_records').select('*').order('period', { ascending: false }).order('id', { ascending: false })
  const recordId = Number(key[2])
  let employeeName: string

  if (key[1] === 'ekip') {
    const { data: member } = await supabase.from('team_members').select('full_name,payroll_name').eq('id', recordId).maybeSingle()
    if (!member) notFound()
    employeeName = member.payroll_name ?? member.full_name
    query.eq('team_member_id', recordId)
  } else {
    const { data: archive } = await supabase.from('payroll_records').select('employee_name').eq('id', recordId).is('team_member_id', null).maybeSingle()
    if (!archive) notFound()
    employeeName = archive.employee_name
    query.is('team_member_id', null).eq('employee_name', employeeName)
  }

  const { data, error } = await query
  if (error) throw new Error('Could not load the payroll report.')
  const rows = data as Payroll[]
  const ids = rows.map(row => row.id)
  const [{ data: payments, error: paymentError }, { data: outsource, error: outsourceError }] = await Promise.all([
    ids.length ? supabase.from('payroll_payments').select('payroll_id,' + PAYROLL_PAYMENT_FIELDS).in('payroll_id', ids).order('id')
      : { data: [], error: null },
    key[1] === 'ekip' && ids.length ? supabase.rpc('outsource_payroll_history', { p_member: recordId }) : { data: [], error: null },
  ])
  if (paymentError) throw new Error('Could not load the payroll payments.')
  if (outsourceError) throw new Error('Could not load the outsource work history.')

  return <PayrollEmployeeCard name={employeeName} rows={rows}
    payments={payments as unknown as (PayrollPayment & { payroll_id: number })[]} outsource={outsource ?? []} embedded={onizleme === '1'} />
}
