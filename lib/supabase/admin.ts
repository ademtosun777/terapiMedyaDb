import { createClient } from '@supabase/supabase-js'
import { supabaseServer } from '@/lib/supabase/server'

/**
 * Server-only client with the Supabase secret key: it can create logins and set passwords.
 * The key lives only in SUPABASE_SECRET_KEY (.env.local and Vercel), never in the browser.
 */
export function supabaseAdmin() {
  const key = process.env.SUPABASE_SECRET_KEY
  if (!key) return null
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** The signed-in user, only if they are an admin. */
export async function currentAdmin() {
  const supabase = await supabaseServer()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  return data?.role === 'admin' ? { user, supabase } : null
}
