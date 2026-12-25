import { createHash, randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { META_OAUTH } from '@/lib/ad-import/panels'
import { currentAdmin } from '@/lib/supabase/admin'

// Starts the one-time sign-in to the Meta panel. Admins only; the panel itself asks for approval.
export async function GET(req: NextRequest) {
  const back = (error: string) => NextResponse.redirect(new URL(`/reklam/aktarim?hata=${error}`, req.nextUrl.origin))
  if (!(await currentAdmin())) return back('yetki')

  const redirect = `${req.nextUrl.origin}/api/ad-import/callback`
  const res = await fetch(META_OAUTH.register, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Terapi yönetim uygulaması',
      redirect_uris: [redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: META_OAUTH.scope,
    }),
  }).catch(() => null)
  const clientId = res?.ok ? (await res.json().catch(() => null))?.client_id : null
  if (!clientId) {
    console.error('ad panel register failed', res?.status)
    return back('kayit')
  }

  const state = randomBytes(24).toString('base64url')
  const verifier = randomBytes(48).toString('base64url')
  const url = new URL(META_OAUTH.authorize)
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: redirect, state, scope: META_OAUTH.scope,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    resource: META_OAUTH.resource,
  }).toString()
  const out = NextResponse.redirect(url)
  out.cookies.set('ad_panel_oauth', JSON.stringify({ state, verifier, clientId }), {
    httpOnly: true, secure: req.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/api/ad-import', maxAge: 600,
  })
  return out
}
