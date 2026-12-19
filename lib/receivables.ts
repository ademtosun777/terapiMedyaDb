export type Receivable = {
  company_id: number; company: string; entity_id: number; currency: string
  cash: number; invoiced: number; oldest_due: string | null; overdue: number
}
export type ReceivableKind = 'elden' | 'faturali'
export const receivableAmount = (row: Receivable, kind: ReceivableKind) => Number(kind === 'elden' ? row.cash : row.invoiced)
