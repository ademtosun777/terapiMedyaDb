// Checks the month arithmetic and the Google side of the import against a stand-in panel.
// Usage: node --env-file=.env.local --import ./scripts/ts-paths.mjs scripts/ad-import-check.ts
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { istanbulDay, openGads, subtract, windows } from '../lib/ad-import/panels.ts'
import { counts } from '../lib/ad-import/run.ts'

// On the 1st the window is exactly the month; later the days after the month are subtracted.
assert.deepEqual(windows('2026-12-01', '2026-12-31'), { whole: 31, after: 0, end: '2026-12-31', yesterday: '2026-12-31' })
assert.deepEqual(windows('2026-11-01', '2026-12-24'), { whole: 54, after: 24, end: '2026-11-30', yesterday: '2026-12-24' })
assert.equal(windows('2027-02-01', '2027-02-28').whole, 28)
assert.throws(() => windows('2026-12-01', '2026-12-24'))
assert.deepEqual(subtract([{ id: '1', name: 'a', spend: 10.3 }, { id: '2', name: 'b', spend: 5 }], [{ id: '2', name: 'b', spend: 5 }]), [{ id: '1', name: 'a', spend: 10.3 }])
const c = (name: string, id = '9') => ({ id, name, spend: 1 })
assert.ok(counts({ rule: 'trp', extra_campaigns: [] }, c(' trp-x')))
assert.ok(!counts({ rule: 'trp', extra_campaigns: [] }, c('PLP')))
assert.ok(counts({ rule: 'trp', extra_campaigns: ['9'] }, c('PLP')))
assert.ok(counts({ rule: 'all', extra_campaigns: [] }, c('PLP')))

// November 2026 = 54 days to 24 December minus 24 days, the real Akdeniz Google figures.
const day = (n: number) => istanbulDay(-n)
const reply = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v) }] })
const range = (gun: number) => `${day(gun)} – ${day(1)}`
let calls = 0
const http = createServer(async (req, res) => {
  // Every third request fails once, as the real panels sometimes do.
  if (++calls % 3 === 0) { res.writeHead(500).end(); return }
  if (req.headers.authorization !== 'Bearer test') { res.writeHead(401).end('{}'); return }
  const server = new McpServer({ name: 'stub', version: '1' })
  server.registerTool('hesaplari_listele', { inputSchema: { sadece_harcayan: z.boolean() } }, async () => reply({ hesaplar: [{ hesap: 'Akdeniz', numara: '518-108-0166', para: 'TRY', veri_guncelleme: `${day(0)} 05:48` }] }))
  server.registerTool('microsoft_hesaplar', {}, async () => reply({ hesaplar: [] }))
  server.registerTool('kampanya_performansi', { inputSchema: { hesap: z.string(), gun: z.number() } }, async ({ gun }) => reply({
    donem: range(gun), kampanyalar: [
      { kampanya_id: '24410975167', ad: 'TRP-AA-Implant-UK #2', maliyet: gun > 31 ? 691390.08 : 245674.3 },
      { kampanya_id: '24456176600', ad: 'PLP Treatment Prices', maliyet: gun > 31 ? 140692.56 : 80159.78 },
    ] }))
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  await transport.handleRequest(req, res)
}).listen(0)
await new Promise(r => http.once('listening', r))
process.env.GADS_MCP_URL = `http://localhost:${(http.address() as { port: number }).port}/mcp`
process.env.GADS_MCP_KEY = 'test'
const thisMonth = `${istanbulDay().slice(0, 7)}-01`
const [y, m] = thisMonth.split('-').map(Number)
const twoBack = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10)
const panel = await openGads(twoBack)
console.log(twoBack, JSON.stringify(await panel.month(panel.accounts[0])))
await panel.close()
process.env.GADS_MCP_KEY = 'wrong'
await assert.rejects(openGads(twoBack))
http.closeAllConnections()
http.close()
console.log('OK')
