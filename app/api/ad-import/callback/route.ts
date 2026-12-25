import { NextResponse, type NextRequest } from 'next/server'
import { META_OAUTH, saveMetaToken } from '@/lib/ad-import/panels'
import { currentAdmin, supabaseAdmin } from '@/lib/supabase/admin'

// The Meta panel sends the admin back here with a one-time code, which is exchanged for the tokens.
export async function GET(req: NextRequest) {
  const back = (query: string) => {
    const r = NextResponse.redirect(new URL(`/reklam/aktarim?${query}`, req.nextUrl.origin))
    r.cookies.set('ad_panel_oauth', '', { path: '/api/ad-import', maxAge: 0 })
    return r
  }
  const db = supabaseAdmin()
  if (!db || !(await currentAdmin())) return back('hata=yetki')

  let saved: { state?: string; verifier?: string; clientId?: string } = {}
  try { saved = JSON.parse(req.cookies.get('ad_panel_oauth')?.value ?? '{}') } catch { /* treated as missing */ }
  const code = req.nextUrl.searchParams.get('code')
  if (!code || !saved.state || !saved.verifier || !saved.clientId || req.nextUrl.searchParams.get('state') !== saved.state) return back('hata=onay')

  const res = await fetch(META_OAUTH.token, {
    method: 'POST',
    cache: 'no-store',
    body: new URLSearchParams({
      grant_type: 'authorization_code', code, client_id: saved.clientId, code_verifier: saved.verifier,
      redirect_uri: `${req.nextUrl.origin}/api/ad-import/callback`, resource: META_OAUTH.resource,
    }),
  }).catch(() => null)
  const token = res?.ok ? await res.json().catch(() => null) : null
  if (!token?.access_token) {
    console.error('ad panel token failed', res?.status)
    return back('hata=onay')
  }
  try {
    await saveMetaToken(db, saved.clientId, token)
  } catch (e) {
    console.error('ad panel token not saved', (e as Error).message)
    return back('hata=kayit')
  }
  return back('baglandi=1')
}
