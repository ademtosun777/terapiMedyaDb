import { CustomerAdHistory } from '@/components/CustomerAdHistory'

export default async function AdHistoryPage({ searchParams }: { searchParams: Promise<{ musteri?: string }> }) {
  const { musteri } = await searchParams
  return <CustomerAdHistory companyId={typeof musteri === 'string' && /^\d+$/.test(musteri) ? musteri : ''} />
}
