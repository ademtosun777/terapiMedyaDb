export const payrollCurrencies = ['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF']
export const cashPayrollCurrencies = ['TRY', 'USD', 'EUR', 'GBP', 'AED']
export const payrollPaymentColors = {
  cash: { tint: 'color-mix(in srgb, #b4ebbd var(--tm), transparent)', badge: 'bg-[#d2e1d8] text-[#085b17]' },
  transfer: { tint: 'color-mix(in srgb, #dcf5e6 var(--tm), transparent)', badge: 'bg-[#d3a3d9] text-[#32208d]' },
  official: { tint: 'color-mix(in srgb, #e1ebfc var(--tm), transparent)', badge: 'bg-[#ffb870] text-[#6d3a06]' },
  sgk: { tint: 'color-mix(in srgb, #f3eef9 var(--tm), transparent)', badge: 'bg-[#f3eef9] text-[#644982]' },
}
export const payrollComponents = [
  ['official', 'Şirket Hesabından', 'From company account'],
  ['transfer', 'Hesaba Havale', 'Bank transfer'],
  ['cash', 'Nakit Ödeme', 'Cash payment'],
  ['sgk', 'SGK masrafı', 'Social security cost'],
] as const

export type Component = typeof payrollComponents[number][0]
export type Payroll = {
  id: number; period: string; team_member_id: number | null; employee_name: string
  currency: string; amount: number; insured: boolean | null; bank_amount: number | null
  cash_amount: number | null; bonus_amount: number | null; payment_method: 'cash' | 'transfer' | 'mixed' | null
  official_amount: number; sgk_cost: number
  source_year: number | null
  position: string | null
  notes: string | null
}
export type PayrollPayment = {
  id: number; component: Component; credited: number; settlement_delta: number; delivered_at: string | null; advance: boolean
  expense: { expense_date: string; currency: string; amount: number; account_id: number; account: { name: string } | null }
}

export const PAYROLL_PAYMENT_FIELDS = 'id,component,credited,settlement_delta,delivered_at,advance,expense:expenses!inner(expense_date,currency,amount,account_id,account:accounts(name))'
export const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100

export function isArchivedPayrollPaid(row: Payroll) {
  return row.source_year != null && row.payment_method === null
}

export function payrollTarget(row: Payroll, component: Component) {
  switch (component) {
    case 'official': return Number(row.official_amount)
    case 'transfer': return roundMoney(Number(row.bank_amount) - Number(row.official_amount))
    case 'cash': return Number(row.cash_amount)
    case 'sgk': return Number(row.sgk_cost)
  }
}

export function payrollRemaining(row: Payroll, component: Component, payments: PayrollPayment[]) {
  return Math.max(0, roundMoney(payrollTarget(row, component) - payments.reduce((sum, p) =>
    sum + (p.component === component ? Number(p.credited) + Number(p.settlement_delta ?? 0) : 0), 0)))
}
export const PAYROLL_HISTORY_START = '2022-06-01'

export function payrollChartPoints(start: string, end: string, amounts: ReadonlyMap<string, number>) {
  const points: { period: string; value: number | null }[] = []
  const date = new Date(`${start}T00:00:00Z`)
  for (let period = start; period <= end; period = date.toISOString().slice(0, 10)) {
    points.push({ period, value: amounts.get(period) ?? null })
    date.setUTCMonth(date.getUTCMonth() + 1)
  }
  return points
}
