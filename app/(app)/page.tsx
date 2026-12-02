'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useMe } from '@/lib/me'
import { money, monthLabel, periodOf } from '@/lib/format'
import { Card, Empty, PageHeader, PeriodPicker, Stat } from '@/components/ui'

type Summary = {
  billed: number; billed_net: number; cost: number; collected: number; expense: number; order_count: number
  overdue_try: number
  receivable: { currency: string; amount: number; amount_try: number; companies: number }[]
  series: { m: string; billed_net: number; collected: number; expense: number }[]
  debtors: { id: number; name: string; currency: string; amount: number; oldest_due: string; orders: number }[]
}

export default function Dashboard() {
  const { me } = useMe()
  const router = useRouter()
  const [period, setPeriod] = useState(periodOf())
  const [entity, setEntity] = useState<string>('')
  const [entities, setEntities] = useState<{ id: number; name: string }[]>([])
  const [data, setData] = useState<Summary | null>(null)
  const [error, setError] = useState('')

  // Reklamcılar doğrudan kendi panellerine gider.
  useEffect(() => { if (me?.role === 'reklamci') router.replace('/reklam') }, [me, router])

  useEffect(() => {
    createClient().from('entities').select('id, name').order('id').then(({ data }) => setEntities(data ?? []))
  }, [])

  useEffect(() => {
    let live = true
    createClient()
      .rpc('dashboard_summary', { p_period: period, p_entity: entity ? Number(entity) : null })
      .then(({ data, error }) => {
        if (!live) return
        if (error) setError(error.message)
        else { setError(''); setData(data as Summary) }
      })
    return () => { live = false }
  }, [period, entity])

  const receivableTry = data?.receivable.reduce((s, r) => s + Number(r.amount_try), 0) ?? 0
  const profit = data ? Number(data.billed_net) - Number(data.cost) - Number(data.expense) : 0
  const maxBar = Math.max(1, ...(data?.series ?? []).flatMap(s => [Number(s.billed_net), Number(s.collected), Number(s.expense)]))

  return (
    <>
      <PageHeader title="Genel Bakış" subtitle="Tutarlar TL'ye her kaydın kendi kuruyla çevrilir">
        <select value={entity} onChange={e => setEntity(e.target.value)}
          className="bg-white border border-line rounded-xl px-3 py-2 text-sm">
          <option value="">Tüm şirketler</option>
          {entities.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <PeriodPicker value={period} onChange={setPeriod} />
      </PageHeader>

      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}

      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
            <Stat label="Ciro (KDV hariç)" value={money(data.billed_net, 'TRY', false)} hint={`${data.order_count} sipariş · KDV dahil ${money(data.billed, 'TRY', false)}`} />
            <Stat label="Tahsilat" value={money(data.collected, 'TRY', false)} tone="green" />
            <Stat label="Gider" value={money(data.expense, 'TRY', false)} hint={`Dış maliyet ${money(data.cost, 'TRY', false)}`} />
            <Stat label="Net kâr (tahmini)" value={money(profit, 'TRY', false)} tone={profit < 0 ? 'red' : 'green'} hint="Ciro − maliyet − gider" />
            <Stat label="Açık alacak" value={money(receivableTry, 'TRY', false)} tone="red" hint={`Vadesi geçen ${money(data.overdue_try, 'TRY', false)}`} />
          </div>

          <div className="grid lg:grid-cols-5 gap-3">
            <Card className="lg:col-span-3 p-4">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold">Son 12 ay</h2>
                <div className="flex gap-3 text-xs text-muted">
                  <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-brand" />Ciro</span>
                  <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />Tahsilat</span>
                  <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-rose-300" />Gider</span>
                </div>
              </div>
              <div className="flex items-end gap-1.5 h-48">
                {data.series.map(s => (
                  <div key={s.m} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={
                    `${monthLabel(s.m)}\nCiro ${money(s.billed_net, 'TRY', false)}\nTahsilat ${money(s.collected, 'TRY', false)}\nGider ${money(s.expense, 'TRY', false)}`}>
                    <div className="w-full flex items-end gap-px h-40">
                      <div className="flex-1 bg-brand rounded-t-sm" style={{ height: `${(Number(s.billed_net) / maxBar) * 100}%` }} />
                      <div className="flex-1 bg-emerald-400 rounded-t-sm" style={{ height: `${(Number(s.collected) / maxBar) * 100}%` }} />
                      <div className="flex-1 bg-rose-300 rounded-t-sm" style={{ height: `${(Number(s.expense) / maxBar) * 100}%` }} />
                    </div>
                    <span className={`text-[10px] ${s.m === period ? 'font-semibold' : 'text-muted'}`}>
                      {monthLabel(s.m).slice(0, 3)}
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="lg:col-span-2">
              <h2 className="text-sm font-semibold px-4 pt-4 pb-2">En yüksek açık alacaklar</h2>
              {data.debtors.length === 0 ? <Empty>Açık alacak yok.</Empty> : (
                <table className="w-full text-sm">
                  <tbody>
                    {data.debtors.map(d => (
                      <tr key={`${d.id}-${d.currency}`} className="border-t border-hairline">
                        <td className="px-4 py-2">
                          <Link href={`/musteriler/${d.id}`} className="font-semibold hover:text-brand">{d.name}</Link>
                          <p className="text-xs text-muted">{d.orders} sipariş · en eski vade {new Date(d.oldest_due).toLocaleDateString('tr-TR')}</p>
                        </td>
                        <td className="px-4 py-2 text-right tabular font-medium">{money(d.amount, d.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {data.receivable.length > 1 && (
                <p className="px-4 py-3 border-t border-hairline text-xs text-muted">
                  Para birimine göre: {data.receivable.map(r => money(r.amount, r.currency)).join(' · ')}
                </p>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  )
}
