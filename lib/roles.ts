export type Role = 'admin' | 'muhasebe' | 'reklamci' | 'user'

export const canFinance = (r: Role | null | undefined) => r === 'admin' || r === 'muhasebe'
