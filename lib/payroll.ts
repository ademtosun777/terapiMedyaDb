export const payrollCurrencies = ['TRY', 'USD', 'EUR', 'GBP', 'AED', 'CAD', 'AUD', 'CHF']
export const cashPayrollCurrencies = ['TRY', 'USD', 'EUR', 'GBP', 'AED']
export const payrollComponents = [
  ['official', 'Şirket Havale', 'Company transfer'],
  ['transfer', 'Kalan havale', 'Remaining transfer'],
  ['cash', 'Elden ödeme', 'Cash payment'],
  ['sgk', 'SGK masrafı', 'Social security cost'],
] as const

export type Component = typeof payrollComponents[number][0]
export type Payroll = {
  id: number; period: string; team_member_id: number | null; employee_name: string
  currency: string; amount: number; insured: boolean | null; bank_amount: number | null
  cash_amount: number | null; bonus_amount: number | null; payment_method: 'cash' | 'transfer' | 'mixed' | null
  official_amount: number; sgk_cost: number
  source_year: number | null
}
export type PayrollPayment = {
  id: number; component: Component; credited: number; settlement_delta: number
  expense: { expense_date: string; currency: string; amount: number; account_id: number; account: { name: string } | null }
}

export const PAYROLL_PAYMENT_FIELDS = 'id,component,credited,settlement_delta,expense:expenses!inner(expense_date,currency,amount,account_id,account:accounts(name))'
export const roundMoney = (amount: number) => Math.round((amount + Number.EPSILON) * 100) / 100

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
