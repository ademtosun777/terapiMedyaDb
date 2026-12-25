// Reads monthly campaign spend from the ad panels at terapimedya.com through their MCP addresses.
//   /reklam (Meta)            signs in with OAuth, connected once on the import screen (tokens in ad_panel_tokens)
//   /gads (Google, Microsoft) uses a key: GADS_MCP_KEY, or the whole address with its key in GADS_MCP_URL
// Server only.

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { SupabaseClient } from '@supabase/supabase-js'

export type Platform = 'meta' | 'google' | 'microsoft'
export type Campaign = { id: string; name: string; spend: number }
export type PanelAccount = { platform: Platform; id: string; name: string; currency: string; updated: string | null }

const META_BASE = 'https://www.terapimedya.com/reklam'
export const META_OAUTH = {
  register: `${META_BASE}/oauth/register.php`,
  authorize: `${META_BASE}/oauth/authorize.php`,
  token: `${META_BASE}/oauth/token.php`,
  scope: 'reklam',
  resource: `${META_BASE}/api/mcp.php`,
}
const GADS_URL = 'https://www.terapimedya.com/gads/mcp.php'

export const googleReady = () => !!(process.env.GADS_MCP_KEY || process.env.GADS_MCP_URL)

/** Error text that is safe to store and show: no query strings, which may hold the key. */
export const safeMessage = (e: unknown) =>
  (e instanceof Error ? e.message : String(e)).replace(/\?[^\s"')]+/g, '').slice(0, 300)

export type TokenReply = { access_token: string; refresh_token?: string; expires_in?: number }

export async function saveMetaToken(db: SupabaseClient, clientId: string, t: TokenReply, oldRefresh: string | null = null) {
  const { error } = await db.from('ad_panel_tokens').upsert({
    platform: 'meta',
    client_id: clientId,
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? oldRefresh,
    expires_at: t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null,
    updated_at: new Date().toISOString(),
  })
  if (error) throw new Error(error.message)
}

async function metaToken(db: SupabaseClient) {
  const { data, error } = await db.from('ad_panel_tokens').select('*').eq('platform', 'meta').maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error('Meta paneli bağlı değil')
  if (!data.expires_at || new Date(data.expires_at).getTime() > Date.now() + 10 * 60_000) return data.access_token as string
  if (!data.refresh_token) throw new Error('Meta panelinin bağlantı süresi doldu, yeniden bağlayın')
  const res = await fetch(META_OAUTH.token, {
    method: 'POST',
    cache: 'no-store',
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: data.refresh_token, client_id: data.client_id }),
  })
  if (!res.ok) throw new Error('Meta panelinin bağlantısı yenilenemedi, yeniden bağlayın')
  const t = await res.json() as TokenReply
  await saveMetaToken(db, data.client_id, t, data.refresh_token)
  return t.access_token
}

type Call = <T>(tool: string, args?: Record<string, unknown>) => Promise<T>

/** The panels sometimes answer 500 for a moment. Every call only reads, so it is safe to ask again. */
const patientFetch: typeof fetch = async (input, init) => {
  for (let attempt = 0; ; attempt++) {
    const last = attempt === 2
    const res = await fetch(input, init).catch(e => { if (last || init?.signal?.aborted) throw e; return null })
    if (res && (res.status < 500 || last)) return res
    await new Promise(r => setTimeout(r, 1000 * (attempt + 1)))
  }
}

async function connect(url: string, bearer: string | null): Promise<{ call: Call; close: () => Promise<void> }> {
  const client = new Client({ name: 'terapi-app', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    fetch: patientFetch,
    requestInit: { cache: 'no-store', headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} },
  }))
  return {
    call: async <T,>(tool: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name: tool, arguments: args }, undefined, { timeout: 60_000 })
      const text = (r.content as { type: string; text?: string }[]).filter(c => c.type === 'text').map(c => c.text).join('')
      if (r.isError) throw new Error(text || tool)
      // Meta campaign ids are bare numbers too long for JavaScript; keep them as text.
      return JSON.parse(text.replace(/:(\s*)(\d{16,})(?=\s*[,}\]])/g, ':$1"$2"')) as T
    },
    close: () => client.close(),
  }
}

/** 'YYYY-MM-DD' of a day in Istanbul, offset days from now. */
export const istanbulDay = (offset = 0) =>
  new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' })

export function monthEnd(period: string) {
  const [y, m] = period.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

/**
 * The panels only answer "the last N days up to yesterday". The month is the window that starts on its
 * first day, minus the window that starts the day after it ends (empty when run on the 1st).
 */
export function windows(period: string, yesterday = istanbulDay(-1)) {
  const end = monthEnd(period)
  const whole = daysBetween(period, yesterday) + 1
  const after = daysBetween(end, yesterday)
  if (after < 0) throw new Error('Ay henüz bitmedi')
  if (whole > 180) throw new Error('Paneller en çok 180 gün geriye gidiyor')
  return { whole, after, end, yesterday }
}

function checkRange(donem: string, days: number, yesterday: string) {
  const [from, to] = donem.match(/\d{4}-\d{2}-\d{2}/g) ?? []
  if (!from || to !== yesterday || daysBetween(from, to) + 1 !== days) throw new Error(`Panel beklenen dönemi vermedi (${donem})`)
}

/** Month spend per campaign = whole window − the days after the month. */
export function subtract(whole: Campaign[], after: Campaign[]): Campaign[] {
  const later = new Map(after.map(c => [c.id, c.spend]))
  return whole
    .map(c => ({ ...c, spend: Math.round((c.spend - (later.get(c.id) ?? 0)) * 100) / 100 }))
    .filter(c => Math.abs(c.spend) >= 0.01)
}

export type Panel = {
  accounts: PanelAccount[]
  /** Campaigns that spent in the month; hidden = campaigns the panel marks as not managed by the agency. */
  month: (account: PanelAccount) => Promise<{ campaigns: Campaign[]; hidden: number }>
  close: () => Promise<void>
}

export async function openMeta(db: SupabaseClient, period: string): Promise<Panel> {
  const w = windows(period)
  const { call, close } = await connect(META_OAUTH.resource, await metaToken(db))
  try {
    const [list, summary] = await Promise.all([
      call<{ id: string; ad: string; para_birimi: string; veri_zamani: string | null }[]>('hesaplari_listele'),
      call<{ donem: string; hesaplar: { id: string; spend: number }[] }>('hesap_ozeti', { gun: w.whole }),
    ])
    checkRange(summary.donem, w.whole, w.yesterday)
    const spent = new Set(summary.hesaplar.filter(a => a.spend > 0).map(a => a.id))
    const read = async (id: string, days: number) => {
      const r = await call<{ donem: string; kampanyalar: { id: string; name: string; spend: number }[]; yonetilmeyen_kampanya?: string }>(
        'kampanya_performansi', { hesap: id, gun: days })
      checkRange(r.donem, days, w.yesterday)
      return {
        list: r.kampanyalar.map(c => ({ id: String(c.id), name: c.name, spend: Number(c.spend) })),
        hidden: Number(/^\d+/.exec(r.yonetilmeyen_kampanya ?? '')?.[0] ?? 0),
      }
    }
    return {
      accounts: list.map(a => ({ platform: 'meta', id: a.id.replace('act_', ''), name: a.ad.trim(), currency: a.para_birimi, updated: a.veri_zamani })),
      month: async account => {
        const id = `act_${account.id}`
        if (!spent.has(id)) return { campaigns: [], hidden: 0 }
        const whole = await read(id, w.whole)
        const after = w.after ? await read(id, w.after) : { list: [] }
        return { campaigns: subtract(whole.list, after.list), hidden: whole.hidden }
      },
      close,
    }
  } catch (e) {
    await close()
    throw e
  }
}

type GadsReply = { donem: string; kampanyalar: { kampanya_id: string; ad: string; maliyet: number }[] }

/** Google Ads and Microsoft (Bing) accounts come from the same panel. */
export async function openGads(period: string): Promise<Panel> {
  const w = windows(period)
  if (!googleReady()) throw new Error('Google paneli anahtarı girilmemiş')
  const { call, close } = await connect(process.env.GADS_MCP_URL || GADS_URL, process.env.GADS_MCP_KEY || null)
  try {
    const [google, bing] = await Promise.all([
      call<{ hesaplar: { hesap: string; numara: string; para: string; veri_guncelleme: string | null }[] }>('hesaplari_listele', { sadece_harcayan: false }),
      call<{ hesaplar: { ad: string; numara: string; para: string; veri: string | null }[] }>('microsoft_hesaplar'),
    ])
    const read = async (account: PanelAccount, days: number) => {
      const r = await call<GadsReply>(account.platform === 'google' ? 'kampanya_performansi' : 'microsoft_hesap', { hesap: account.id, gun: days })
      checkRange(r.donem, days, w.yesterday)
      return r.kampanyalar.map(c => ({ id: String(c.kampanya_id), name: c.ad, spend: Number(c.maliyet) }))
    }
    return {
      accounts: [
        ...google.hesaplar.map(a => ({ platform: 'google' as const, id: a.numara, name: a.hesap.trim(), currency: a.para, updated: a.veri_guncelleme })),
        ...bing.hesaplar.map(a => ({ platform: 'microsoft' as const, id: a.numara, name: a.ad.trim(), currency: a.para, updated: a.veri })),
      ],
      month: async account => ({
        campaigns: subtract(await read(account, w.whole), w.after ? await read(account, w.after) : []),
        hidden: 0,
      }),
      close,
    }
  } catch (e) {
    await close()
    throw e
  }
}
