'use client'

import { use, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Building2, Mail, Phone } from 'lucide-react'
import { Badge, Card, Empty, PageHeader, SummaryStrip, THead, th } from '@/components/ui'
import { TINT, money } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { PageTitle } from '@/components/PageTitle'
import { mailLink } from '@/lib/mail'
import { createClient } from '@/lib/supabase/client'

// Kişi kartı: one person and every company they are a contact of, with each company's
// balance and the person's total open debt per currency.

type Contact = { id: number; full_name: string; phone: string | null; email: string | null; notes: string | null }
type Firm = { id: number; name: string; active: boolean; is_primary: boolean }
type Balance = { company_id: number; currency: string; billed: number; paid: number; remaining: number }

const CUR_ORDER = ['TRY', 'USD', 'EUR', 'GBP']
const curRank = (c: string) => { const i = CUR_ORDER.indexOf(c); return i < 0 ? 9 : i }

export default function PersonCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [contact, setContact] = useState<Contact | null | undefined>(undefined)
  const [firms, setFirms] = useState<Firm[]>([])
  const [balances, setBalances] = useState<Balance[]>([])

  useEffect(() => {
    let live = true
    const cid = Number(id)
    Promise.all([
      supabase.from('contacts').select('id, full_name, phone, email, notes').eq('id', cid).maybeSingle(),
      supabase.from('company_contacts').select('is_primary, company:companies!inner(id, name, active)').eq('contact_id', cid),
    ]).then(async ([c, links]) => {
      const list = ((links.data ?? []) as unknown as { is_primary: boolean; company: { id: number; name: string; active: boolean } }[])
        .map(l => ({ ...l.company, is_primary: l.is_primary }))
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
      const bal = list.length
        ? await supabase.from('company_balances').select('company_id, currency, billed, paid, remaining').in('company_id', list.map(f => f.id))
        : { data: [] }
      if (!live) return
      setContact((c.data as Contact | null) ?? null)
      setFirms(list)
      setBalances((bal.data as Balance[] | null) ?? [])
    })
    return () => { live = false }
  }, [supabase, id])

  const totals = useMemo(() => {
    const m = new Map<string, { billed: number; paid: number; remaining: number }>()
    for (const b of balances) {
      const t = m.get(b.currency) ?? { billed: 0, paid: 0, remaining: 0 }
      t.billed += Number(b.billed); t.paid += Number(b.paid); t.remaining += Number(b.remaining)
      m.set(b.currency, t)
    }
    return [...m.entries()].sort((a, b) => curRank(a[0]) - curRank(b[0]))
  }, [balances])

  if (contact === undefined) return <><PageTitle>{tx('Firma Yetkilisi', 'Contact')}</PageTitle><p className="text-sm text-muted">…</p></>
  if (contact === null) return <Empty>{tx('Kişi bulunamadı.', 'Person not found.')}</Empty>

  const open = totals.filter(([, t]) => Math.abs(t.remaining) > 0.05)
  const byCompany = (cid: number) => balances.filter(b => b.company_id === cid).sort((a, b) => curRank(a.currency) - curRank(b.currency))

  return (
    <div>
      <Link href="/yetkililer" className="mb-2 inline-flex items-center gap-1 text-xs text-muted hover:text-brand">
        <ArrowLeft size={13} /> {tx('Firma yetkilileri', 'Company contacts')}
      </Link>
      <PageTitle>{contact.full_name}</PageTitle>
      <PageHeader title={contact.full_name} subtitle={`#${contact.id} · ${tx(`${firms.length} firma`, `${firms.length} ${firms.length === 1 ? 'company' : 'companies'}`)}`} />

      <SummaryStrip tint={TINT.customers}
        primary={{ label: tx('Toplam açık borç', 'Total open debt'), value: open.length ? money(open[0][1].remaining, open[0][0]) : money(0), hint: tx('Tüm firmaları', 'All companies') }}
        title={tx('Para birimine göre', 'By currency')}
        items={totals.map(([cur, t]) => ({
          label: cur, value: money(t.remaining, cur), tone: t.remaining > 0.05 ? 'red' as const : 'green' as const,
          hint: tx(`Ciro ${money(t.billed, cur)} · Ödenen ${money(t.paid, cur)}`, `Billed ${money(t.billed, cur)} · Paid ${money(t.paid, cur)}`),
        }))} />

      <div className="grid gap-3 lg:grid-cols-[18rem_1fr]">
        <Card title={tx('İletişim', 'Contact')} tint={TINT.customers}>
          <div className="space-y-2 p-4 text-sm">
            <p className="flex items-center gap-2"><Phone size={14} className="text-muted" />
              {contact.phone ? <a className="hover:text-brand" href={'tel:' + contact.phone}>{contact.phone}</a> : '—'}</p>
            <p className="flex items-center gap-2 break-all"><Mail size={14} className="text-muted" />
              {contact.email ? <a className="hover:text-brand" {...mailLink(contact.email)}>{contact.email}</a> : '—'}</p>
            {contact.notes && <p className="text-xs text-gray-600 whitespace-pre-line">{contact.notes}</p>}
          </div>
        </Card>

        <Card title={tx('Firmaları', 'Companies')} icon={<Building2 size={16} color="var(--brand)" />} tint={TINT.customers} className="overflow-x-auto">
          {firms.length === 0 ? <p className="p-4 text-sm text-muted">{tx('Bağlı firma yok.', 'No linked company.')}</p> : (
            <table className="w-full text-sm">
              <THead tint={TINT.customers}>
                <th className={th}>ID</th>
                <th className={th}>{tx('Firma', 'Company')}</th>
                <th className={th + ' text-right'}>{tx('Ciro', 'Billed')}</th>
                <th className={th + ' text-right'}>{tx('Ödenen', 'Paid')}</th>
                <th className={th + ' text-right'}>{tx('Kalan', 'Remaining')}</th>
              </THead>
              <tbody>
                {firms.map(f => {
                  const rows = byCompany(f.id)
                  return (
                    <tr key={f.id} className="border-t border-hairline align-top hover:bg-bg">
                      <td className="px-3 py-2 text-xs tabular text-muted">#{f.id}</td>
                      <td className="px-3 py-2">
                        <Link href={'/musteriler/' + f.id} className={`font-semibold hover:text-brand ${f.active ? '' : 'text-muted'}`}>{f.name}</Link>
                        <div className="mt-0.5 flex gap-1">
                          {f.is_primary && <Badge tone="brand">{tx('Firma Ana Yetkilisi', 'Primary Company Contact')}</Badge>}
                          {!f.active && <Badge>{tx('Pasif', 'Inactive')}</Badge>}
                        </div>
                      </td>
                      {(['billed', 'paid', 'remaining'] as const).map(k => (
                        <td key={k} className={`px-3 py-2 text-right tabular whitespace-nowrap ${k === 'remaining' ? 'font-semibold' : ''}`}>
                          {rows.length ? rows.map(b => (
                            <p key={b.currency} className={k === 'remaining' && Number(b.remaining) > 0.05 ? 'text-red-700' : ''}>{money(b[k], b.currency)}</p>
                          )) : '—'}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  )
}
