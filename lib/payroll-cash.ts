import { roundMoney } from './payroll'

type Banknote = { denomination: number; pieces: number }
export type CashStock = { currency: string; rate: number; balance: number; notes: Banknote[] }
type Choice = { amount: number; equivalent: number; notes: Banknote[] }

function choicesFor(stock: CashStock, ceiling: number): Choice[] {
  const limit = Math.min(Math.floor(stock.balance), Math.ceil((ceiling + .005) / stock.rate))
  const reachable = new Map<number, Banknote[]>([[0, []]])
  for (const { denomination, pieces } of stock.notes) {
    if (!Number.isInteger(denomination) || denomination <= 0) continue
    let available = Math.min(Math.floor(limit / denomination), Math.floor(pieces))
    // Binary groups cover every possible count without iterating over individual notes.
    for (let group = 1; available > 0; group *= 2) {
      const count = Math.min(group, available)
      available -= count
      for (const [amount, notes] of [...reachable]) {
        const next = amount + count * denomination
        if (next <= limit && !reachable.has(next)) reachable.set(next, [...notes, { denomination, pieces: count }])
      }
    }
  }
  return [...reachable].sort(([a], [b]) => a - b).map(([amount, notes]) => ({
    amount, equivalent: Math.round(roundMoney(amount * stock.rate) * 100), notes,
  }))
}

export function suggestPayrollCash(target: number, stock: CashStock[], tolerance: number) {
  if (!Number.isFinite(target) || target <= 0) return null
  const targetCents = Math.round(target * 100)
  const toleranceCents = Math.round(tolerance * 100)
  const currencies = stock.filter(item => Number.isFinite(item.rate) && item.rate > 0 && item.balance > 0)
    .map(item => ({ currency: item.currency, choices: choicesFor(item, target + tolerance) }))
    .filter(item => item.choices.length > 1).sort((a, b) => a.choices.length - b.choices.length)
  const capacity = Array<number>(currencies.length + 1).fill(0)
  for (let i = currencies.length - 1; i >= 0; i--) {
    capacity[i] = capacity[i + 1] + (currencies[i].choices.at(-1)?.equivalent ?? 0)
  }
  const path: (Choice & { currency: string })[] = []
  const visited = currencies.map(() => new Set<number>())
  function search(index: number, paid: number): boolean {
    if (paid > 0 && Math.abs(targetCents - paid) <= toleranceCents) return true
    if (index === currencies.length || paid > targetCents + toleranceCents
      || paid + capacity[index] < targetCents - toleranceCents || visited[index].has(paid)) return false
    visited[index].add(paid)
    const { currency, choices } = currencies[index]
    const desired = targetCents - paid
    let low = 0
    let high = choices.length
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (choices[middle].equivalent < desired) low = middle + 1
      else high = middle
    }
    let left = low - 1
    let right = low
    while (left >= 0 || right < choices.length) {
      if (left >= 0 && paid + choices[left].equivalent + capacity[index + 1] < targetCents - toleranceCents) left = -1
      if (right < choices.length && choices[right].equivalent > desired + toleranceCents) right = choices.length
      if (left < 0 && right >= choices.length) break
      const choice = right >= choices.length || (left >= 0 && desired - choices[left].equivalent <= choices[right].equivalent - desired)
        ? choices[left--] : choices[right++]
      if (choice.amount) path.push({ currency, ...choice })
      if (search(index + 1, paid + choice.equivalent)) return true
      if (choice.amount) path.pop()
    }
    return false
  }
  return search(0, 0) ? path.map(choice => ({
    currency: choice.currency, amount: choice.amount, equivalent: choice.equivalent / 100,
    notes: [...choice.notes.reduce((totals, note) =>
      totals.set(note.denomination, (totals.get(note.denomination) ?? 0) + note.pieces), new Map<number, number>())]
      .sort(([a], [b]) => b - a),
  })) : null
}
