import { supabaseAdmin } from '@/lib/supabase/admin'

// Web sitelerindeki teklif formunun gönderdiği talepleri web_leads tablosuna yazar.
// Giriş gerektirmez; yalnızca izinli sitelerden gelen istekleri kabul eder.
const ORIGINS = [
  'https://www.terapimedya.com', 'https://terapimedya.com',
  'https://www.terapimedia.com', 'https://terapimedia.com',
  'http://localhost:4321', 'http://localhost:4322', 'http://localhost:4323',
]

function cors(origin: string | null) {
  const allow = origin && ORIGINS.includes(origin) ? origin : ORIGINS[0]
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    Vary: 'Origin',
  }
}

const str = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req.headers.get('origin')) })
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const headers = cors(origin)
  if (origin && !ORIGINS.includes(origin)) return Response.json({ error: 'origin' }, { status: 403, headers })

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return Response.json({ error: 'json' }, { status: 400, headers }) }

  const name = str(body.name, 120)
  const phone = str(body.phone, 30)
  if (!name || name.length < 2 || !phone || phone.replace(/\D/g, '').length < 10) {
    return Response.json({ error: 'contact' }, { status: 422, headers })
  }

  // Cloudflare Turnstile anahtarı tanımlıysa doğrula
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (secret) {
    const token = str(body.turnstileToken, 2048)
    const check = token && await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: new URLSearchParams({ secret, response: token }),
    }).then(r => r.json()).catch(() => null)
    if (!check?.success) return Response.json({ error: 'captcha' }, { status: 403, headers })
  }

  const admin = supabaseAdmin()
  if (!admin) return Response.json({ error: 'missing_key' }, { status: 501, headers })

  const services = Array.isArray(body.services) ? body.services.map(s => String(s).slice(0, 40)).slice(0, 12) : []
  const utm = body.utm && typeof body.utm === 'object' ? body.utm : {}
  const { error } = await admin.from('web_leads').insert({
    site: str(body.site, 60) ?? 'unknown',
    lang: str(body.lang, 5),
    services,
    pages: str(body.pages, 40), languages: str(body.languages, 40), sector: str(body.sector, 60),
    budget: str(body.budget, 40), timing: str(body.timing, 40),
    name, phone,
    email: str(body.email, 160), company: str(body.company, 160), message: str(body.message, 3000),
    page: str(body.page, 300), source: str(body.source, 120), utm,
    ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
    user_agent: str(req.headers.get('user-agent'), 300),
  })
  if (error) return Response.json({ error: 'db' }, { status: 500, headers })
  return Response.json({ ok: true }, { headers })
}
