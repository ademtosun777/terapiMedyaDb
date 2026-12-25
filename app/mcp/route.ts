import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { createClient } from '@supabase/supabase-js'
import { canFinance } from '@/lib/roles'
import { terapiServer } from '@/lib/mcp/tools'

// MCP server for Claude: https://app.terapimedya.com/mcp
// Users sign in through the OAuth server of Supabase Auth; every request carries that user's own access token.

/** 401 sends Claude to the sign-in (see app/.well-known/oauth-protected-resource). */
function signInNeeded(req: Request) {
  const metadata = `${new URL(req.url).origin}/.well-known/oauth-protected-resource/mcp`
  return Response.json({ error: 'unauthorized' }, {
    status: 401,
    headers: { 'WWW-Authenticate': `Bearer resource_metadata="${metadata}"` },
  })
}

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]
  if (!token) return signInNeeded(req)

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user } } = await db.auth.getUser(token)
  if (!user) return signInNeeded(req)
  const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (!canFinance(profile?.role)) return Response.json({ error: 'forbidden' }, { status: 403 })

  // Stateless: a new server for each request, so it works on any function instance.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await terapiServer(db).connect(transport)
  return transport.handleRequest(req)
}

/** No server-sent stream; without a token, the answer still points to the sign-in. */
export async function GET(req: Request) {
  if (!req.headers.get('authorization')) return signInNeeded(req)
  return new Response(null, { status: 405, headers: { Allow: 'POST' } })
}
