import { Consent } from './Consent'

export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string | string[] }> }) {
  const { authorization_id: id } = await searchParams
  return <Consent id={typeof id === 'string' ? id : null} />
}
