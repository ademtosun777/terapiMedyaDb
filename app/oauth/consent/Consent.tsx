'use client'

import { useEffect, useState } from 'react'
import { PageTitle } from '@/components/PageTitle'
import { createClient } from '@/lib/supabase/client'
import { useLang } from '@/lib/i18n'
import { canFinance } from '@/lib/roles'

/** Any program can register at the OAuth server, so access is only ever handed to Claude's own addresses. */
function isClaude(url: string) {
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'https:' && (hostname === 'claude.ai' || hostname === 'claude.com')
  } catch { return false }
}

type State = 'loading' | 'ask' | 'busy' | 'invalid' | 'stranger' | 'role'

/** "Connect Claude to this account?" — Supabase Auth sends people here when they add the connector in Claude. */
export function Consent({ id }: { id: string | null }) {
  const { tx } = useLang()
  const [state, setState] = useState<State>(id ? 'loading' : 'invalid')
  const [email, setEmail] = useState('')

  useEffect(() => {
    if (!id) return
    let live = true
    ;(async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      const { data: profile } = user ? await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle() : { data: null }
      if (!live) return
      if (!canFinance(profile?.role)) return setState('role')
      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id)
      if (!live) return
      if (error || !data) return setState('invalid')
      if (!('authorization_id' in data)) {   // approved before
        if (isClaude(data.redirect_url)) window.location.assign(data.redirect_url)
        else setState('stranger')
        return
      }
      setEmail(data.user.email)
      setState(isClaude(data.redirect_uri) ? 'ask' : 'stranger')
    })()
    return () => { live = false }
  }, [id])

  async function decide(allow: boolean) {
    setState('busy')
    const { oauth } = createClient().auth
    const { data, error } = allow
      ? await oauth.approveAuthorization(id!, { skipBrowserRedirect: true })
      : await oauth.denyAuthorization(id!, { skipBrowserRedirect: true })
    if (error || !data) return setState('invalid')
    if (!isClaude(data.redirect_url)) return setState('stranger')
    window.location.assign(data.redirect_url)
  }

  const message = {
    loading: tx('Yükleniyor…', 'Loading…'),
    invalid: tx('Bağlantı isteği geçersiz ya da süresi dolmuş. Claude’dan yeniden bağlanın.', 'This request is invalid or has expired. Connect again from Claude.'),
    stranger: tx('Bu istek Claude’dan gelmiyor, izin verilemez.', 'This request does not come from Claude and cannot be allowed.'),
    role: tx('Claude bağlantısı yalnızca admin ve muhasebe hesaplarına açık.', 'The Claude connection is only for admin and accounting accounts.'),
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-bg">
      <PageTitle>{tx('Claude bağlantısı', 'Claude connection')}</PageTitle>
      <div className="bg-white rounded-2xl shadow-sm w-full max-w-md p-8 border border-line">
        <h1 className="text-lg font-bold mb-3">{tx('Claude, Terapi Medya’ya bağlansın mı?', 'Connect Claude to Terapi Medya?')}</h1>
        {state === 'ask' || state === 'busy' ? (
          <>
            <p className="text-sm text-muted mb-4">{email}</p>
            <p className="text-sm mb-6">{tx(
              'Claude müşteri, yetkili, sipariş, tahsilat, gider, kasa ve web talebi kayıtlarını sizin yetkinizle okuyabilecek. Bağlantı araçları kayıt ekleyemez, değiştiremez ve silemez.',
              'Claude will be able to read customers, contacts, orders, payments, expenses, accounts and web leads with your permissions. The connection has no tools to add, change or delete records.')}</p>
            <div className="flex gap-2">
              <button type="button" disabled={state === 'busy'} onClick={() => decide(false)}
                className="flex-1 py-2.5 rounded-xl text-sm font-semibold border border-line hover:bg-bg disabled:opacity-50">{tx('Vazgeç', 'Cancel')}</button>
              <button type="button" disabled={state === 'busy'} onClick={() => decide(true)}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-brand hover:opacity-90 disabled:opacity-50">{tx('İzin ver', 'Allow')}</button>
            </div>
          </>
        ) : <p className="text-sm text-muted" role="status">{message[state]}</p>}
      </div>
    </div>
  )
}
