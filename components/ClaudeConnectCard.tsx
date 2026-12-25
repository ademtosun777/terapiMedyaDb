'use client'

import { useState } from 'react'
import { Check, Copy, Plug } from 'lucide-react'
import { useLang } from '@/lib/i18n'
import { Button, Card, field } from '@/components/ui'

// Always the live address: Claude cannot reach a local copy of the app.
const MCP_URL = 'https://app.terapimedya.com/mcp'

/** Address and steps to add the app to Claude as a connector (server: app/mcp/route.ts). */
export function ClaudeConnectCard() {
  const { tx } = useLang()
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(MCP_URL)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* not allowed: the address can still be selected by hand */ }
  }

  return (
    <Card title={tx('Claude’a bağla', 'Connect to Claude')} icon={<Plug size={16} color="var(--brand)" />}>
      <div className="p-4 space-y-3 text-sm">
        <div className="flex gap-2">
          <input readOnly value={MCP_URL} aria-label={tx('Bağlantı adresi', 'Connection address')} onFocus={e => e.target.select()} className={`${field} flex-1 min-w-0`} />
          <Button onClick={copy}>
            <span className="inline-flex items-center gap-1.5" aria-live="polite">
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copied ? tx('Kopyalandı', 'Copied') : tx('Kopyala', 'Copy')}
            </span>
          </Button>
        </div>
        <ol className="list-decimal pl-5 space-y-1">
          <li>
            <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer" className="font-semibold underline">{tx('Claude bağlantılarını aç', 'Open Claude connectors')}</a>
            {tx(', Add → Add custom connector seç.', ', choose Add → Add custom connector.')}
          </li>
          <li>{tx('Adresi yapıştır ve ekle.', 'Paste the address and add it.')}</li>
          <li>{tx('Connect’e bas, Terapi hesabınla giriş yap ve izin ver.', 'Click Connect, sign in with your Terapi account and allow access.')}</li>
        </ol>
        <p className="text-[11px] text-muted">{tx('Claude kayıtları senin yetkinle okur; ekleyemez, değiştiremez, silemez.', 'Claude reads records with your permissions; it cannot add, change or delete them.')}</p>
      </div>
    </Card>
  )
}
