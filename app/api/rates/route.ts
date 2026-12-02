import { supabaseServer } from '@/lib/supabase/server'
import { fetchTcmb } from '@/lib/tcmb'

// POST /api/rates: pulls today's TCMB file and saves it as the signed-in user.
// Only admin and muhasebe may write exchange_rates (row level security), so others get 403.
export async function POST() {
  const supabase = await supabaseServer()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'not signed in' }, { status: 401 })

  let rates
  try {
    rates = await fetchTcmb()
  } catch (e) {
    return Response.json({ error: `TCMB: ${(e as Error).message}` }, { status: 502 })
  }
  if (rates.length === 0) return Response.json({ error: 'TCMB returned no rates' }, { status: 502 })

  const { error } = await supabase.from('exchange_rates').upsert(rates, { onConflict: 'rate_date,currency' })
  if (error) return Response.json({ error: error.message }, { status: error.code === '42501' ? 403 : 500 })
  return Response.json({ date: rates[0].rate_date, count: rates.length })
}
