'use client'

import { useEffect, useMemo, useState } from 'react'
import { FilterSelect } from '@/components/FilterSelect'
import Link from 'next/link'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, Card, Empty, Modal, Notice, PeriodPicker, THead, field, th } from '@/components/ui'
import { monthLabel, num, parsePayrollAmount, payrollMoney } from '@/lib/format'
import { useLang } from '@/lib/i18n'
import { payrollCurrencies, roundMoney } from '@/lib/payroll'
import { createClient } from '@/lib/supabase/client'

type Vendor = { id: number; name: string; team_member_id: number | null; repeat_recurring: boolean }
type Cost = { id: number; vendor_id: number; period: string; project: string; kind: 'recurring' | 'project'; currency: string; amount: number; subscription_id: number | null; notes: string | null; sale_amount: number | null }
type PayrollLink = { vendor_id: number; payroll_id: number; currency: string; amount: number; paid: number }
type Member = { id: number; full_name: string; payroll_name: string | null }
type Subscription = {
  id: number; unit_price: number | null; currency: string
  ads_pricing: 'commission' | 'fixed_fee' | null
  companies: { name: string }; services: { name: string }
}

function subscriptionLabel(item: Subscription) {
  const service = item.services.name === 'Sosyal Medya Ynt.Dnş.' ? 'Sosyal Medya Danışmanlığı' : item.services.name
  return `${item.companies.name} - ${service}`
}

function subscriptionPrice(item: Subscription | undefined) {
  return item && item.ads_pricing !== 'commission' && item.unit_price != null ? Number(item.unit_price) : null
}

export function OutsourcePayroll({ onOpenPayroll, onCostsChanged }: { onOpenPayroll: () => void; onCostsChanged: () => void }) {
  const { lang, tx } = useLang()
  const supabase = useMemo(() => createClient(), [])
  const [period, setPeriod] = useState(() => `${new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 7)}-01`)
  const [selection, setSelection] = useState('')
  const [data, setData] = useState<{ period: string; vendors: Vendor[]; costs: Cost[]; payroll: PayrollLink[]; members: Member[]; subscriptions: Subscription[] } | null>(null)
  const [editor, setEditor] = useState<{ type: 'cost'; cost?: Cost } | { type: 'vendor'; vendor?: Vendor } | null>(null)
  const [removing, setRemoving] = useState<{ cost: Cost; period: string } | null>(null)
  const [removeBusy, setRemoveBusy] = useState(false)
  const [removeError, setRemoveError] = useState('')
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const current = data?.period === period ? data : null

  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    Promise.all([
      supabase.from('outsource_vendors').select('id,name,team_member_id,repeat_recurring').order('name').abortSignal(signal),
      supabase.rpc('outsource_period_costs', { p_period: period }).order('kind').order('project').abortSignal(signal),
      supabase.from('outsource_payroll_records').select('vendor_id,payroll_id,currency,amount,paid').eq('period', period).order('payroll_id').abortSignal(signal),
      supabase.from('team_members').select('id,full_name,payroll_name').is('payroll_alias_of', null).order('full_name').abortSignal(signal),
      supabase.from('subscriptions').select('id,unit_price,currency,ads_pricing,companies!inner(name),services!inner(name)').order('id').abortSignal(signal),
    ]).then(([vendors, costs, payroll, members, subscriptions]) => {
      if (signal.aborted) return
      const problem = vendors.error ?? costs.error ?? payroll.error ?? members.error ?? subscriptions.error
      if (problem) { setError(problem.message); return }
      setData({
        period, vendors: vendors.data ?? [], costs: costs.data ?? [], payroll: payroll.data ?? [], members: members.data ?? [],
        subscriptions: (subscriptions.data ?? []) as unknown as Subscription[]
      })
    })
    return () => controller.abort()
  }, [period, revision, supabase])

  const vendors = current?.vendors.filter(vendor => !selection || String(vendor.id) === selection) ?? []
  const subscriptionUses = new Map<number, number>()
  for (const cost of current?.costs ?? []) {
    if (cost.subscription_id == null) continue
    subscriptionUses.set(cost.subscription_id, (subscriptionUses.get(cost.subscription_id) ?? 0) + 1)
  }
  const selected = vendors.length === 1 ? vendors[0] : undefined
  function saved() { setEditor(null); setError(''); setRevision(value => value + 1); onCostsChanged() }
  async function removeCost() {
    if (!removing || removeBusy) return
    const { cost, period: removalPeriod } = removing
    setRemoveBusy(true); setRemoveError('')
    const table = supabase.from('outsource_costs')
    const result = cost.period === removalPeriod
      ? await table.update({ removed: true }).eq('id', cost.id).eq('removed', false).select('id').single()
      : await table.insert({
        vendor_id: cost.vendor_id, period: removalPeriod, project: cost.project, kind: cost.kind,
        currency: cost.currency, amount: cost.amount, subscription_id: cost.subscription_id, notes: cost.notes,
        removed: true
      }).select('id').single()
    setRemoveBusy(false)
    if (result.error) { setRemoveError(result.error.message); return }
    setRemoving(null)
    saved()
  }

  return <>
    <div className="bg-white rounded-2xl border border-line p-3 mb-3 flex flex-wrap items-center gap-2">
      <PeriodPicker value={period} firstYear={2022} onChange={value => { setPeriod(value); setError('') }} />
      <FilterSelect className={field} value={selection} onChange={value => setSelection(value)} aria-label={tx('Dış kaynak', 'Vendor')}>
        <option value="">{tx('Tüm dış kaynaklar', 'All vendors')}</option>
        {data?.vendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
      </FilterSelect>
      <Button variant="ghost" disabled={!current} onClick={() => setEditor({ type: 'vendor', vendor: selection ? selected : undefined })}>
        {selection && selected ? tx('Dış Kaynağı Düzenle', 'Edit Vendor') : tx('Dış Kaynak Ekle', 'Add Vendor')}
      </Button>
      <Button disabled={!current?.vendors.length} onClick={() => setEditor({ type: 'cost' })}>
        <span className="inline-flex items-center gap-1.5"><Plus size={14} />{tx('İş Ekle', 'Add Work')}</span>
      </Button>
    </div>
    {error && <Notice tone="red">{error}</Notice>}
    {!current && !error && <Card><Empty>{tx('Yükleniyor…', 'Loading…')}</Empty></Card>}
    {current && !vendors.length && <Card><Empty>{tx('Dış kaynak bulunamadı.', 'No vendors found.')}</Empty></Card>}
    <div className="space-y-3">
      {vendors.map(vendor => {
        const costs = current?.costs.filter(cost => cost.vendor_id === vendor.id) ?? []
        const payroll = current?.payroll.filter(item => item.vendor_id === vendor.id) ?? []
        const currencies = [...new Set([...costs.map(cost => cost.currency), ...payroll.map(item => item.currency)])]
        const work = costs.map(cost => {
          const subscription = current?.subscriptions.find(item => item.id === cost.subscription_id)
          const price = cost.kind === 'project' ? cost.sale_amount : subscriptionPrice(subscription)
          const sale = price == null ? null : {
            amount: Number(price), currency: cost.kind === 'project' ? cost.currency : subscription?.currency ?? cost.currency,
          }
          const sharedSubscription = cost.subscription_id !== null && (subscriptionUses.get(cost.subscription_id) ?? 0) > 1
          return {
            cost, subscription, sale,
            margin: sale?.currency === cost.currency && !sharedSubscription ? roundMoney(sale.amount - Number(cost.amount)) : null
          }
        })
        return <Card key={vendor.id} title={<span className="text-[#783d24]">{vendor.name} - {monthLabel(period, lang)}</span>}
          tint="color-mix(in srgb, #f3cbb4 var(--tm), transparent)" className="min-w-0">
          <div className="grid gap-2 p-3">
            {!vendor.team_member_id && <p className="text-xs text-[#783d24]">
              {tx('Bu dış kaynağın Terapi Team bağlantısı yok.', 'This vendor has no Terapi Team link.')}{' '}
              <button type="button" className="underline hover:text-brand" onClick={() => setEditor({ type: 'vendor', vendor })}>
                {tx('Maaş bağlantısını seç', 'Choose payroll link')}
              </button>
            </p>}
            {currencies.map(currency => {
              const currencyWork = work.filter(item => item.cost.currency === currency)
              const comparable = currencyWork.filter(item => item.margin !== null)
              const profit = roundMoney(comparable.reduce((sum, item) => sum + (item.margin ?? 0), 0))
              const total = roundMoney(costs.filter(cost => cost.currency === currency).reduce((sum, cost) => sum + Number(cost.amount), 0))
              const matches = payroll.filter(item => item.currency === currency)
              const booked = roundMoney(matches.reduce((sum, item) => sum + Number(item.amount), 0))
              const paid = roundMoney(matches.reduce((sum, item) => sum + Number(item.paid), 0))
              return <div key={currency} className="grid grid-cols-2 gap-2 rounded-lg bg-bg p-2 text-xs sm:grid-cols-3 xl:grid-cols-6">
                <div className={`rounded-md px-2 py-1 ${profit < 0 ? 'bg-[#fce9e3] text-[#893e2d]' : 'bg-[#e3f2e8] text-[#285a41]'}`}>
                  {tx('Aylık Brüt Kâr', 'Monthly gross profit')}
                  <strong className="block tabular">{comparable.length ? payrollMoney(profit, currency) : '—'}</strong>
                  {comparable.length < currencyWork.length && <span>{tx(`${comparable.length}/${currencyWork.length} iş hesaplandı`, `${comparable.length}/${currencyWork.length} items calculated`)}</span>}
                </div>
                <p>{tx('Proje toplamı', 'Work total')} <strong className="block tabular">{payrollMoney(total, currency)}</strong></p>
                <p>{tx('Maaş kayıt toplamı', 'Payroll total')} <strong className="block tabular">{matches.length ? payrollMoney(booked, currency) : '—'}</strong></p>
                <p>{tx('Ödenen', 'Paid')} <strong className="block tabular">{matches.length ? payrollMoney(paid, currency) : '—'}</strong></p>
                <p>{tx('Kalan Proje Tutarı', 'Remaining work total')} <strong className="block tabular">{matches.length ? payrollMoney(Math.max(0, roundMoney(total - paid)), currency) : '—'}</strong></p>
                <p>{tx('Proje / maaş farkı', 'Work / payroll difference')} <strong className="block tabular">{matches.length ? payrollMoney(roundMoney(total - booked), currency) : '—'}</strong></p>
                {matches.map(item => <Link key={item.payroll_id} className="col-span-full w-fit text-brand hover:underline"
                  href={`/maaslar?donem=${period}&kayit=${item.payroll_id}`} onClick={onOpenPayroll}>{tx('Maaş kaydını aç', 'Open payroll record')}{matches.length > 1 && ` #${item.payroll_id}`}</Link>)}
                {!matches.length && <p className="col-span-full text-gray-600">{tx('Bu dönem ve para biriminde bağlı maaş kaydı yok.', 'No linked payroll record for this period and currency.')}</p>}
              </div>
            })}
            {!costs.length && <Empty>{tx('Bu ay için iş kaydı yok.', 'No work recorded for this month.')}</Empty>}
            {!!costs.length && <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-xs">
                <THead tint="color-mix(in srgb, #eef6f4 var(--tm), transparent)"><th className={th}>{tx('İş / Proje', 'Work / Project')}</th><th className={th}>{tx('Tür', 'Type')}</th>
                  <th className={th}>{tx('Notlar', 'Notes')}</th>
                  <th className={`${th} text-right`}>{tx('Satış Tutarı', 'Sale amount')}</th>
                  <th className={`${th} text-right`}>{tx('Dış Kaynak Ödeme', 'Outsource Cost')}</th>
                  <th className={`${th} text-right`}>{tx('Brüt Kâr', 'Gross profit')}</th><th className="w-20" /></THead>
                <tbody>{work.map(({ cost, subscription, sale, margin }) => <tr key={cost.id} className="border-t border-hairline align-top">
                  <td className="px-3 py-2">{subscription ? subscriptionLabel(subscription) : cost.project}
                    {cost.period !== period && <span className="ml-2 text-[#23665d]">{tx('Devreden', 'Carried forward')}</span>}
                  </td>
                  <td className="px-3 py-2">{cost.kind === 'recurring' ? tx('Abonelik', 'Subscription') : tx('Ek iş', 'Extra work')}</td>
                  <td className="max-w-56 whitespace-pre-wrap break-words px-3 py-2 text-gray-600">{cost.notes || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular"
                    title={subscription ? tx('Güncel abonelik fiyatı', 'Current subscription price') : undefined}>{sale ? payrollMoney(sale.amount, sale.currency) : '—'}</td>
                  <td className="px-3 py-2 text-right tabular">{payrollMoney(cost.amount, cost.currency)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular">{margin === null ? '—' : payrollMoney(margin, cost.currency)}</td>
                  <td><div className="flex items-center justify-end gap-0.5 pr-2">
                    <button type="button" className="rounded-md p-1.5 text-muted hover:text-brand"
                      aria-label={`${cost.project} · ${tx('Düzenle', 'Edit')}`} onClick={() => setEditor({ type: 'cost', cost })}><Pencil size={14} /></button>
                    <button type="button" className="rounded-md p-1.5 text-muted hover:text-red-700"
                      aria-label={`${cost.project} · ${tx('Sil', 'Delete')}`} onClick={() => { setRemoveError(''); setRemoving({ cost, period }) }}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div></td>
                </tr>)}</tbody>
              </table>
            </div>}
          </div>
        </Card>
      })}
    </div>
    {editor && current && <OutsourceEditor editor={editor} vendors={current.vendors} members={current.members} subscriptions={current.subscriptions} period={period}
      selected={selection} onClose={() => setEditor(null)} onSaved={saved} />}
    {removing && <Modal title={tx('Dış kaynak işini sil', 'Delete outsource work')} onClose={() => { if (!removeBusy) setRemoving(null) }}
      footer={<>
        <Button variant="ghost" disabled={removeBusy} onClick={() => setRemoving(null)}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button variant="danger" disabled={removeBusy} onClick={removeCost}>{tx('Sil', 'Delete')}</Button>
      </>}>
      <p className="text-sm">{removing.cost.project}</p>
      {removing.cost.kind === 'recurring' && <p className="text-xs text-gray-600">
        {tx('Bu abonelik kalemi seçili aydan başlayarak devretmez. Daha ileri bir ayda girilmiş kayıtlar kendi döneminde geçerli kalır.', 'This subscription item stops carrying forward from the selected month. Entries already added for later months still apply in their periods.')}
      </p>}
      {removeError && <Notice tone="red">{removeError}</Notice>}
    </Modal>}
  </>
}

function OutsourceEditor({ editor, vendors, members, subscriptions, period, selected, onClose, onSaved }: {
  editor: { type: 'cost'; cost?: Cost } | { type: 'vendor'; vendor?: Vendor }
  vendors: Vendor[]; members: Member[]; subscriptions: Subscription[]; period: string; selected: string; onClose: () => void; onSaved: () => void
}) {
  const { tx } = useLang()
  const cost = editor.type === 'cost' ? editor.cost : undefined
  const vendor = editor.type === 'vendor' ? editor.vendor : undefined
  const [name, setName] = useState(cost?.project ?? vendor?.name ?? '')
  const [vendorId, setVendorId] = useState(cost ? String(cost.vendor_id) : selected || String(vendors[0]?.id ?? ''))
  const [member, setMember] = useState(vendor?.team_member_id ? String(vendor.team_member_id) : '')
  const [repeat, setRepeat] = useState(vendor?.repeat_recurring ?? false)
  const [kind, setKind] = useState(cost?.kind ?? 'project')
  const [subscription, setSubscription] = useState(cost?.subscription_id ? String(cost.subscription_id) : '')
  const [subscriptionSearch, setSubscriptionSearch] = useState('')
  const [currency, setCurrency] = useState(cost?.currency ?? 'TRY')
  const [amount, setAmount] = useState(cost ? num(cost.amount) : '')
  const [saleAmount, setSaleAmount] = useState(cost?.sale_amount != null ? num(cost.sale_amount) : '')
  const [notes, setNotes] = useState(cost?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const carried = !!cost && cost.period !== period
  const selectedSubscription = subscriptions.find(item => String(item.id) === subscription)
  const terms = subscriptionSearch.toLocaleLowerCase('tr').trim().split(/\s+/).filter(Boolean)
  const displaySubscriptionPrice = (item: Subscription) => {
    const price = subscriptionPrice(item)
    return price !== null ? payrollMoney(price, item.currency)
      : item.ads_pricing === 'commission' ? tx('Oranlı fiyat', 'Commission pricing') : tx('Fiyat girilmemiş', 'No price set')
  }
  const matchingSubscriptions = terms.length ? subscriptions.filter(item => {
    const label = `${subscriptionLabel(item)} ${item.services.name}`.toLocaleLowerCase('tr')
    return terms.every(term => label.includes(term))
  }).slice(0, 12) : []
  function chooseSubscription(item: Subscription) {
    setSubscription(String(item.id))
    setSubscriptionSearch('')
    if (!name.trim()) setName(subscriptionLabel(item))
  }
  async function save() {
    if (busy || !name.trim()) return
    const value = parsePayrollAmount(amount)
    const sale = kind === 'project' ? parsePayrollAmount(saleAmount) : null
    if (editor.type === 'cost' && (!value || !Number.isFinite(value) || value <= 0 || roundMoney(value) !== value || !vendorId)) {
      setError(tx('Geçerli bir tutar ve dış kaynak seçin.', 'Enter a valid amount and vendor.')); return
    }
    if (editor.type === 'cost' && sale !== null && (!Number.isFinite(sale) || sale < 0 || roundMoney(sale) !== sale)) {
      setError(tx('Geçerli bir satış tutarı girin.', 'Enter a valid sale amount.')); return
    }
    setBusy(true); setError('')
    const supabase = createClient()
    const vendorRow = { name: name.trim(), team_member_id: member ? Number(member) : null, repeat_recurring: repeat }
    const costRow = {
      vendor_id: Number(vendorId), period, project: name.trim(), kind, currency, amount: value,
      subscription_id: kind === 'recurring' && subscription ? Number(subscription) : null, notes: notes.trim() || null, sale_amount: sale
    }
    const result = editor.type === 'vendor'
      ? await (vendor ? supabase.from('outsource_vendors').update(vendorRow).eq('id', vendor.id) : supabase.from('outsource_vendors').insert(vendorRow)).select('id').single()
      : await (cost && !carried ? supabase.from('outsource_costs').update(costRow).eq('id', cost.id) : supabase.from('outsource_costs').insert(costRow)).select('id').single()
    if (!result.error && editor.type === 'vendor' && member) {
      const sync = await supabase.rpc('sync_outsource_payroll', { p_vendor: result.data.id, p_period: period })
      if (sync.error) {
        setBusy(false)
        setError(tx('Dış kaynak kaydedildi, maaş aktarımı başarısız oldu.', 'The vendor was saved, but payroll sync failed.') + ` ${sync.error.message}`)
        return
      }
    }
    setBusy(false)
    if (result.error) { setError(result.error.message); return }
    onSaved()
  }
  return <Modal title={editor.type === 'vendor' ? tx('Dış Kaynak', 'Vendor') : tx('Dış Kaynak İşi', 'Outsource Work')} onClose={() => { if (!busy) onClose() }}>
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); void save() }}>
      <label className="grid gap-1 text-sm">{editor.type === 'vendor' ? tx('Ad', 'Name') : tx('İş / Proje', 'Work / Project')}
        <input className={field} value={name} required readOnly={carried} onChange={event => setName(event.target.value)} />
      </label>
      {editor.type === 'vendor' ? <><label className="grid gap-1 text-sm">{tx('Maaş bağlantısı', 'Payroll link')}
        <select className={field} value={member} onChange={event => setMember(event.target.value)}>
          <option value="">{tx('Bağlantı yok', 'No link')}</option>
          {members.map(item => <option key={item.id} value={item.id}>{item.payroll_name ?? item.full_name}</option>)}
        </select>
      </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={repeat} onChange={event => setRepeat(event.target.checked)} />
          {tx('Abonelik işlerini sonraki aylara devret', 'Carry subscription work to future months')}
        </label></> : <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-sm">{tx('Dış kaynak', 'Vendor')}
          <select className={field} value={vendorId} disabled={carried} onChange={event => setVendorId(event.target.value)}>{vendors.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        </label>
        <label className="grid gap-1 text-sm">{tx('Tür', 'Type')}
          <select className={field} value={kind} disabled={carried} onChange={event => setKind(event.target.value as Cost['kind'])}>
            <option value="recurring">{tx('Abonelik', 'Subscription')}</option><option value="project">{tx('Ek iş', 'Extra work')}</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">{tx('Dış Kaynak Ödeme', 'Outsource Cost')}<input className={field} value={amount} inputMode="decimal" required onChange={event => setAmount(event.target.value)} /></label>
        <label className="grid gap-1 text-sm">{tx('Para birimi', 'Currency')}
          <select className={field} value={currency} disabled={carried} onChange={event => setCurrency(event.target.value)}>{payrollCurrencies.map(code => <option key={code}>{code}</option>)}</select>
        </label>
        {kind === 'project' && <label className="col-span-2 grid gap-1 text-sm">{tx('Satış Tutarı', 'Sale amount')} · {currency}
          <input className={field} value={saleAmount} inputMode="decimal" onChange={event => setSaleAmount(event.target.value)} />
        </label>}
        {kind === 'recurring' && <div className="col-span-2 grid min-w-0 gap-1 text-sm">
          <label className="grid gap-1">{tx('Mevcut müşteri aboneliği', 'Existing customer subscription')}
            <input type="search" autoComplete="off" className={field} value={subscriptionSearch} onChange={event => setSubscriptionSearch(event.target.value)}
              placeholder={tx('Müşteri veya hizmet ara', 'Search by customer or service')}
              onKeyDown={event => {
                if (event.key !== 'Enter' || !terms.length) return
                event.preventDefault()
                if (matchingSubscriptions.length === 1) chooseSubscription(matchingSubscriptions[0])
              }} />
          </label>
          {selectedSubscription && <div className="flex items-center justify-between gap-2 rounded-md bg-brand-soft px-2 py-1 text-xs">
            <span>{subscriptionLabel(selectedSubscription)} · <strong>{displaySubscriptionPrice(selectedSubscription)}</strong></span>
            <button type="button" className="text-brand hover:underline" onClick={() => setSubscription('')}>{tx('Kaldır', 'Clear')}</button>
          </div>}
          {!!terms.length && <div className="max-h-44 overflow-y-auto rounded-md border border-line bg-white">
            {matchingSubscriptions.length ? matchingSubscriptions.map(item => <button key={item.id} type="button"
              className="flex w-full items-baseline justify-between gap-2 px-2 py-1.5 text-left text-xs hover:bg-brand-soft focus-visible:bg-brand-soft"
              onClick={() => chooseSubscription(item)}><span>{subscriptionLabel(item)}</span>
              <span className="shrink-0 tabular text-[#783d24]">{displaySubscriptionPrice(item)}</span></button>)
              : <p className="px-2 py-1.5 text-xs text-gray-600">{tx('Eşleşen abonelik yok.', 'No matching subscriptions.')}</p>}
          </div>}
        </div>}
      </div>}
      {editor.type === 'cost' && <label className="grid gap-1 text-sm">{tx('Notlar', 'Notes')}
        <textarea className={field} rows={4} value={notes} onChange={event => setNotes(event.target.value)} />
      </label>}
      {error && <Notice tone="red">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>{tx('Vazgeç', 'Cancel')}</Button>
        <Button type="submit" disabled={busy}>{tx('Kaydet', 'Save')}</Button>
      </div>
    </form>
  </Modal>
}
