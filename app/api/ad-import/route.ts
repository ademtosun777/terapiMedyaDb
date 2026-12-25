import { googleReady, safeMessage, windows } from '@/lib/ad-import/panels'
import { runImport } from '@/lib/ad-import/run'
import { canFinance } from '@/lib/roles'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { supabaseServer } from '@/lib/supabase/server'

// The import screen: GET says which panels are connected, POST {period} runs the import now.
export const maxDuration = 300

async function financeUser() {
  const supabase = await supabaseServer()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  return canFinance(data?.role) ? user : null
}

export async function GET() {
  if (!(await financeUser())) return Response.json({ error: 'forbidden' }, { status: 403 })
  const db = supabaseAdmin()
  if (!db) return Response.json({ error: 'missing_key' }, { status: 501 })
  const { data, error } = await db.from('ad_panel_tokens').select('platform').eq('platform', 'meta').maybeSingle()
  if (error) return Response.json({ error: error.message }, { status: 500 })
  return Response.json({ meta: !!data, google: googleReady() })
}

export async function POST(req: Request) {
  const user = await financeUser()
  if (!user) return Response.json({ error: 'forbidden' }, { status: 403 })
  const db = supabaseAdmin()
  if (!db) return Response.json({ error: 'missing_key' }, { status: 501 })
  const { period } = await req.json().catch(() => ({}))
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(period ?? '')) return Response.json({ error: 'Geçersiz dönem' }, { status: 400 })
  try {
    windows(period)
    const { ok } = await runImport(db, period, user.id)
    return Response.json({ ok })
  } catch (e) {
    return Response.json({ error: safeMessage(e) }, { status: 400 })
  }
}
