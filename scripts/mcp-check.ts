// Calls every /mcp tool once against the database (read only) and prints sizes, not records.
// Usage: node --env-file=.env.local scripts/mcp-check.ts
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createClient } from '@supabase/supabase-js'
import { terapiServer } from '../lib/mcp/tools.ts'

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } })
const client = new Client({ name: 'check', version: '1' })
const [a, b] = InMemoryTransport.createLinkedPair()
await terapiServer(db).connect(a)
await client.connect(b)

const month = { from: '2026-12-01', to: '2026-12-31' }
const calls: [string, Record<string, unknown>][] = [
  ['genel_ozet', month], ['musteri_ara', { q: 'swiss' }], ['musteri_detay', { id: 173 }], ['borclu_listesi', {}],
  ['siparisler', { ...month, status: 'open', limit: 5 }], ['tahsilatlar', { ...month, limit: 5 }],
  ['giderler', { from: '2026-01-01', to: '2026-12-31', limit: 5 }], ['kasa_hesaplar', {}], ['web_talepleri', {}],
]
const names = (await client.listTools()).tools.map(t => t.name)
console.log('tools:', names.length, 'untested:', names.filter(n => !calls.some(c => c[0] === n)).join() || '-')
await Promise.all(calls.map(async ([name, args]) => {
  const result = await client.callTool({ name, arguments: args })
  const text = (result.content as { text: string }[])[0].text
  if (result.isError) { process.exitCode = 1; return console.log('FAIL', name, text) }
  const shape = Object.entries(JSON.parse(text)).map(([k, v]) => `${k}:${Array.isArray(v) ? v.length : typeof v}`)
  console.log('OK', name, `${text.length} chars`, shape.join(' '))
}))
await client.close()
