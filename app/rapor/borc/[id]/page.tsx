'use client'

import { DateInput } from '@/components/DateInput'

import { SortTh, sortRows, useSort } from '@/components/SortTh'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ArrowLeft, Download, Printer } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { fmtDate, useLang } from '@/lib/i18n'
import { money, num } from '@/lib/format'
import type { PayAccount } from '@/components/CompanyAccounts'

// Bakiye Kartı: a printable statement of account for one customer, in Terapi's colours.
// Print → "Save as PDF" in the browser gives the PDF to send.

const ORANGE = '#F39200'      // logo orange
const INK = '#3A3A3A'
const SOFT = '#FFF4E5'

type Statement = {
  company: {
    id: number; name: string; legal_name: string | null; tax_number: string | null; tax_office: string | null
    address: string | null; city: string | null; country: string | null; contact: string | null
  } | null
  orders: {
    id: number; order_date: string; due_date: string; service: string; project: string | null
    notes: string | null; currency: string; quantity: number; unit_price: number; subtotal: number
    tax_rate: number | null; tax: number; total: number; paid: number; remaining: number; entity_id: number
  }[]
  totals: { currency: string; n: number; subtotal: number; tax: number; total: number; paid: number; remaining: number | null; overdue: number | null }[]
  advance: { currency: string; amount: number }[]
  entities: { id: number; name: string; legal_name: string | null; bank_name: string | null; iban: string | null; account_no: string | null }[]
}

export default function DebtStatement() {
  const { sort, toggle } = useSort<'id' | 'order_date' | 'due_date' | 'service' | 'quantity' | 'unit_price' | 'subtotal' | 'tax' | 'total' | 'paid' | 'remaining'>({ key: 'order_date', dir: 'desc' })
  const { id } = useParams<{ id: string }>()
  const supabase = useMemo(() => createClient(), [])
  const { lang, setLang, tx, tn } = useLang()
  const [all, setAll] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [data, setData] = useState<Statement | null>(null)
  const [error, setError] = useState('')
  const [payAccounts, setPayAccounts] = useState<PayAccount[]>([])
  const sheet = useRef<HTMLDivElement>(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')

  useEffect(() => {
    let live = true
    supabase.rpc('debt_statement', { p_company: Number(id), p_all: all, p_from: from || null, p_to: to || null })
      .then(({ data, error }) => {
        if (!live) return
        if (error) setError(error.message)
        else setData(data as Statement)
      })
    return () => { live = false }
  }, [supabase, id, all, from, to])

  useEffect(() => {
    let live = true
    supabase.rpc('company_pay_accounts', { p_company: Number(id) }).then(({ data }) => { if (live) setPayAccounts((data as PayAccount[]) ?? []) })
    return () => { live = false }
  }, [supabase, id])

  const today = new Date().toLocaleDateString('sv-SE')
  const c = data?.company
  const open = data?.totals.filter(t => Number(t.remaining ?? 0) > 0.05) ?? []
  const statementEntityIds = new Set(data?.orders.map(order => order.entity_id) ?? [])
  const issuer = (statementEntityIds.size === 1
    ? data?.entities.find(entity => statementEntityIds.has(entity.id))
    : undefined) ?? data?.entities.find(entity => entity.name === 'Terapi Medya')
  const issuerName = issuer?.legal_name?.trim() || issuer?.name || 'TRP Medya Web Yazılım Bilgisayar Reklamcılık Ltd. Şti.'
  // The customer's own pay-in accounts (for the currencies on this statement + the default);
  // without any, the company's general bank details.
  const curs = new Set(data?.totals.map(t => t.currency) ?? [])
  const assigned = payAccounts.filter(a => a.currency === null || curs.has(a.currency))
  const banks = assigned.length || payAccounts.length
    ? (assigned.length ? assigned : payAccounts).map(a => ({ id: a.account_id, name: a.holder ?? a.entity, legal_name: a.holder, bank_name: a.bank_name,
        iban: a.iban, account_no: null as string | null, swift: a.swift, currency: a.currency, kind: a.kind, account: a.name,
        bank_address: a.bank_address, transfer_method: a.transfer_method }))
    : (data?.entities.filter(e => e.iban) ?? []).map(e => ({ ...e, swift: null as string | null, currency: null as string | null, kind: 'bank', account: null as string | null,
        bank_address: null, transfer_method: null }))

  useEffect(() => {
    if (c) document.title = `${tx('Bakiye Kartı', 'Balance Statement')} · ${c.name} · ${fmtDate(today, lang)}`
  }, [c, lang, today, tx])

  async function downloadJpg() {
    if (!sheet.current || !c || exporting) return
    setExporting(true)
    setExportError('')
    const frame = document.createElement('div')
    Object.assign(frame.style, { position: 'absolute', left: '-1200px', top: '0', width: '1120px' })
    frame.setAttribute('aria-hidden', 'true')
    const card = sheet.current.cloneNode(true) as HTMLDivElement
    card.style.margin = '0'
    card.style.fontFamily = getComputedStyle(sheet.current).fontFamily
    frame.append(card)
    document.body.append(frame)
    try {
      await document.fonts.ready
      const { getFontEmbedCSS, toCanvas } = await import('html-to-image')
      const fontEmbedCSS = await getFontEmbedCSS(card)
      if (!fontEmbedCSS.includes('data:')) throw new Error('Report font could not be embedded')
      const capture = await toCanvas(card, {
        pixelRatio: 2,
        fontEmbedCSS,
      })
      const padding = Math.round(capture.width / 1120 * 24)
      const canvas = document.createElement('canvas')
      canvas.width = capture.width + padding * 2
      canvas.height = capture.height + padding * 2
      const context = canvas.getContext('2d')
      if (!context) throw new Error('JPEG canvas unavailable')
      context.fillStyle = '#F7F6FB'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(capture, padding, padding)
      const jpg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95))
      if (!jpg || jpg.type !== 'image/jpeg') throw new Error('JPEG export failed')
      const link = document.createElement('a')
      const name = c.name.replace(/[<>:"/\\|?*]/g, '-').trim()
      link.href = URL.createObjectURL(jpg)
      link.download = `${tx('Bakiye Kartı', 'Balance Statement')} - ${name} - ${today}.jpg`
      document.body.append(link)
      link.click()
      link.remove()
      const url = link.href
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch {
      setExportError(tx('JPG oluşturulamadı. Tekrar deneyebilirsin.', 'Could not create the JPG. Please try again.'))
    } finally {
      frame.remove()
      setExporting(false)
    }
  }

  return (
    <div className="min-h-screen bg-bg print:bg-white">
      {/* Screen-only toolbar */}
      <div className="print:hidden sticky top-0 z-10 bg-white border-b border-line">
        <div className="max-w-[1120px] mx-auto px-4 py-2.5 flex flex-wrap items-center gap-3">
          <Link href={`/musteriler/${id}`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-brand">
            <ArrowLeft size={15} /> {tx('Cari karta dön', 'Back to customer')}
          </Link>
          <div className="flex gap-1 p-1 rounded-xl bg-bg border border-line">
            {([[false, 'Açık borçlar', 'Open items'], [true, 'Tüm siparişler', 'All orders']] as const).map(([v, tr, en]) => (
              <button key={String(v)} onClick={() => setAll(v)} className="px-3 py-1 rounded-lg text-xs font-semibold"
                style={all === v ? { background: '#E8673A', color: '#fff' } : { color: '#4A4A4A' }}>{tx(tr, en)}</button>
            ))}
          </div>
          <div className="flex items-center gap-1 text-xs">
            <DateInput aria-label={tx('Başlangıç tarihi', 'Start date')} value={from} onChange={e => setFrom(e.target.value)}
              className="w-28 rounded-lg border border-line px-1.5 py-1" />
            <span className="text-muted" aria-hidden="true">–</span>
            <DateInput aria-label={tx('Bitiş tarihi', 'End date')} value={to} onChange={e => setTo(e.target.value)}
              className="w-28 rounded-lg border border-line px-1.5 py-1" />
          </div>
          <span className="flex-1" />
          <div className="flex items-center gap-1 p-1 rounded-lg bg-bg border border-line">
            {(['tr', 'en'] as const).map(l => (
              <button key={l} onClick={() => setLang(l)} className="px-2.5 py-1 rounded-md text-xs font-semibold"
                style={{ background: lang === l ? '#E8673A' : 'transparent', color: lang === l ? '#fff' : '#9CA3AF' }}>{l.toUpperCase()}</button>
            ))}
          </div>
          <button type="button" disabled={!c || exporting} onClick={downloadJpg}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold hover:text-brand disabled:opacity-50">
            <Download size={15} /> {exporting ? tx('JPG hazırlanıyor…', 'Preparing JPG…') : tx('JPG İndir', 'Download JPG')}
          </button>
          <button onClick={() => window.print()} className="px-4 py-2 rounded-xl text-sm font-semibold text-white bg-brand hover:opacity-90 inline-flex items-center gap-1.5">
            <Printer size={15} /> {tx('Yazdır / PDF', 'Print / PDF')}
          </button>
        </div>
      </div>

      {exportError && <p role="alert" className="mx-auto max-w-[1120px] p-4 text-sm text-red-700 print:hidden">{exportError}</p>}
      {error && <p className="max-w-[1120px] mx-auto p-4 text-sm text-red-500">{error}</p>}
      {!data ? <p className="max-w-[1120px] mx-auto p-6 text-sm text-muted">{tx('Yükleniyor…', 'Loading…')}</p> : !c ? (
        <p className="max-w-[1120px] mx-auto p-6 text-sm text-red-500">{tx('Müşteri bulunamadı.', 'Customer not found.')}</p>
      ) : (
        <div ref={sheet} className="sheet max-w-[1120px] mx-auto my-6 print:my-0 bg-white rounded-2xl print:rounded-none shadow-sm print:shadow-none border border-line print:border-0 px-10 py-9 print:p-0" style={{ color: INK }}>
          {/* Header */}
          <div className="flex items-start gap-6">
            <div className="flex-1">
              <p className="text-xs" style={{ color: '#8A8A8A' }}>{issuerName}</p>
              <h1 className="text-3xl font-bold mt-1 leading-tight">
                <span style={{ color: ORANGE }}>{tx('Bakiye Kartı', 'Balance Statement')}</span>{' '}
                <span style={{ color: '#9A9A9A' }} className="font-semibold">{tx('Hesap Dökümü', 'Account Details')}</span>
              </h1>
              <div className="h-[3px] w-24 mt-3 rounded-full" style={{ background: ORANGE }} />
            </div>
            <div className="text-right">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/terapi-logo-reports.png" alt="Terapi" width={84} height={84} className="ml-auto" style={{ width: 84, height: 84 }} />
              <p className="text-xs italic mt-2" style={{ color: '#8A8A8A' }}>{tx('Rapor tarihi', 'Report date')}: {fmtDate(today, lang)}</p>
            </div>
          </div>

          {/* Customer + totals */}
          <div className="grid grid-cols-5 gap-8 mt-8">
            <div className="col-span-3">
              <h2 className="text-sm font-bold uppercase tracking-wider pb-1.5 mb-3 border-b" style={{ color: ORANGE, borderColor: '#EFE6DA' }}>{tx('Müşteri', 'Customer')}</h2>
              <p className="text-lg font-bold">{c.name}</p>
              {c.legal_name && <p className="text-sm mt-0.5">{c.legal_name}</p>}
              <div className="mt-3 space-y-1 text-left text-xs">
                {c.contact && <p><span style={{ color: '#8A8A8A' }}>{tx('Yetkili', 'Contact')}:</span> {c.contact}</p>}
                {(c.tax_number || c.tax_office) && <p>
                  {c.tax_number && <span><span style={{ color: '#8A8A8A' }}>{tx('Vergi numarası', 'Tax number')}:</span> {c.tax_number}</span>}
                  {c.tax_number && c.tax_office && <span className="mx-2 text-muted" aria-hidden="true">|</span>}
                  {c.tax_office && <span><span style={{ color: '#8A8A8A' }}>{tx('Vergi dairesi', 'Tax office')}:</span> {c.tax_office}</span>}
                </p>}
              </div>
              {c.address && <p className="text-xs mt-1.5"><span style={{ color: '#8A8A8A' }}>{tx('Adres', 'Address')}:</span> {c.address}</p>}
            </div>
            <div className="col-span-2">
              <h2 className="text-sm font-bold uppercase tracking-wider pb-1.5 mb-3 border-b" style={{ color: ORANGE, borderColor: '#EFE6DA' }}>{tx('Toplam borç', 'Total due')}</h2>
              {open.length === 0 ? (
                <p className="text-lg font-bold" style={{ color: '#16A34A' }}>{tx('Açık borç yok', 'Nothing due')} ✓</p>
              ) : open.map(t => (
                <div key={t.currency} className="rounded-xl px-4 py-3 mb-2" style={{ background: SOFT }}>
                  <p className="text-2xl font-bold tabular" style={{ color: '#C2410C' }}>{money(t.remaining, t.currency)}</p>
                  {Number(t.overdue ?? 0) > 0.05 && (
                    <p className="text-xs mt-0.5" style={{ color: '#B91C1C' }}>{tx('Vadesi geçen', 'Overdue')}: {money(t.overdue, t.currency)}</p>
                  )}
                </div>
              ))}
              {data.advance.map(a => (
                <p key={a.currency} className="text-xs mt-1" style={{ color: '#16A34A' }}>{tx('Avans (henüz mahsup edilmemiş)', 'Advance (not yet applied)')}: {money(a.amount, a.currency)}</p>
              ))}
            </div>
          </div>

          {/* Details */}
          <h2 className="text-sm font-bold uppercase tracking-wider pb-1.5 mt-8 mb-0 border-b" style={{ color: ORANGE, borderColor: '#EFE6DA' }}>
            {all ? tx('Sipariş detayı', 'Order details') : tx('Borç detayı', 'Debt details')}
          </h2>
          {data.orders.length === 0 ? (
            <p className="text-sm py-6" style={{ color: '#8A8A8A' }}>{tx('Bu kriterlerde sipariş yok.', 'No orders for these criteria.')}</p>
          ) : (
            <table className="w-full text-[11.5px] mt-1">
              <thead>
                <tr style={{ color: '#6B6B6B' }} className="text-left">
                  <SortTh k="id" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold whitespace-nowrap">{tx('Sipariş ID', 'Order ID')}</SortTh>
                  <SortTh k="order_date" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold">{tx('Tarih', 'Date')}</SortTh>
                  <SortTh k="due_date" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold">{tx('Vade', 'Due')}</SortTh>
                  <SortTh k="service" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold" firstDir="asc">{tx('Hizmet', 'Service')}</SortTh>
                  <SortTh k="quantity" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold" align="right">{tx('Adet', 'Qty')}</SortTh>
                  <SortTh k="unit_price" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold" align="right">{tx('Birim fiyat', 'Unit price')}</SortTh>
                  <SortTh k="subtotal" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold" align="right">{tx('Tutar', 'Amount')}</SortTh>
                  <SortTh k="tax" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold" align="right">{tx('KDV', 'VAT')}</SortTh>
                  <SortTh k="total" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold" align="right">{tx('Toplam', 'Total')}</SortTh>
                  <SortTh k="paid" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold" align="right">{tx('Ödenen', 'Paid')}</SortTh>
                  <SortTh k="remaining" sort={sort} onSort={toggle} className="py-2 px-2 font-semibold" align="right">{tx('Kalan', 'Due')}</SortTh>
                </tr>
              </thead>
              <tbody>
                {sortRows(data.orders, sort, (o, key) => o[key]).map((o, i) => {
                  const late = Number(o.remaining) > 0.05 && o.due_date < today
                  return (
                    <tr key={o.id} style={{ background: i % 2 ? '#FCFAF7' : undefined, borderTop: '1px solid #F1ECE4' }}>
                      <td className="py-1.5 pr-2 tabular whitespace-nowrap">{o.id}</td>
                      <td className="py-1.5 pr-2 whitespace-nowrap">{fmtDate(o.order_date, lang)}</td>
                      <td className="py-1.5 pr-2 whitespace-nowrap" style={{ color: late ? '#B91C1C' : undefined }}>{fmtDate(o.due_date, lang)}</td>
                      <td className="py-1.5 pr-2">
                        {tn(o.service)}
                        {(o.project || o.notes) && <span style={{ color: '#8A8A8A' }}> · {[o.project, o.notes].filter(Boolean).join(' · ')}</span>}
                      </td>
                      <td className="py-1.5 pl-2 text-right tabular">{num(o.quantity).replace(/,00$/, '')}</td>
                      <td className="py-1.5 pl-2 text-right tabular whitespace-nowrap">{money(o.unit_price, o.currency)}</td>
                      <td className="py-1.5 pl-2 text-right tabular whitespace-nowrap">{money(o.subtotal, o.currency)}</td>
                      <td className="py-1.5 pl-2 text-right tabular whitespace-nowrap" style={{ color: '#8A8A8A' }}>
                        {Number(o.tax) ? <>{money(o.tax, o.currency)} <span className="text-[10px]">%{num(o.tax_rate ?? 0).replace(/,00$/, '')}</span></> : '—'}
                      </td>
                      <td className="py-1.5 pl-2 text-right tabular whitespace-nowrap font-semibold">{money(o.total, o.currency)}</td>
                      <td className="py-1.5 pl-2 text-right tabular whitespace-nowrap" style={{ color: '#16A34A' }}>{Number(o.paid) ? money(o.paid, o.currency) : '—'}</td>
                      <td className="py-1.5 pl-2 text-right tabular whitespace-nowrap font-bold" style={{ color: Number(o.remaining) > 0.05 ? '#C2410C' : '#9A9A9A' }}>
                        {Number(o.remaining) > 0.05 ? money(o.remaining, o.currency) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                {data.totals.map(t => (
                  <tr key={t.currency} className="font-bold" style={{ borderTop: `2px solid ${ORANGE}` }}>
                    <td className="py-2 pr-2" colSpan={4}>{tx('Genel toplam', 'Grand total')} · {t.currency} <span className="font-normal" style={{ color: '#8A8A8A' }}>({t.n} {tx('kalem', 'items')})</span></td>
                    <td />
                    <td />
                    <td className="py-2 pl-2 text-right tabular whitespace-nowrap">{money(t.subtotal, t.currency)}</td>
                    <td className="py-2 pl-2 text-right tabular whitespace-nowrap" style={{ color: '#8A8A8A' }}>{money(t.tax, t.currency)}</td>
                    <td className="py-2 pl-2 text-right tabular whitespace-nowrap">{money(t.total, t.currency)}</td>
                    <td className="py-2 pl-2 text-right tabular whitespace-nowrap" style={{ color: '#16A34A' }}>{money(t.paid, t.currency)}</td>
                    <td className="py-2 pl-2 text-right tabular whitespace-nowrap" style={{ color: '#C2410C' }}>{money(t.remaining ?? 0, t.currency)}</td>
                  </tr>
                ))}
              </tfoot>
            </table>
          )}

          {/* Payment details */}
          {banks.length > 0 && (
            <div className="mt-8 rounded-xl px-5 py-4 flex flex-wrap gap-x-10 gap-y-2 text-xs" style={{ background: SOFT }}>
              <p className="w-full text-sm font-bold" style={{ color: ORANGE }}>{tx('Ödeme bilgileri', 'Payment details')}</p>
              {banks.map(b => (
                <div key={b.id} className="space-y-0.5">
                  {b.currency && <p className="text-[11px] font-bold" style={{ color: ORANGE }}>{tx(`${b.currency} ödemeleri için`, `For ${b.currency} payments`)}</p>}
                  {b.kind === 'cash'
                    ? <p><b>{tx('Elden / nakit ödeme', 'Cash payment')}</b>{b.account ? <span style={{ color: '#8A8A8A' }}> · {b.account}</span> : null}</p>
                    : <p><span style={{ color: '#8A8A8A' }}>{tx('Alıcı', 'Beneficiary')}:</span> <b>{b.legal_name ?? b.name}</b></p>}
                  {b.bank_name && <p><span style={{ color: '#8A8A8A' }}>{tx('Banka', 'Bank')}:</span> {b.bank_name}</p>}
                  {b.iban && <p><span style={{ color: '#8A8A8A' }}>IBAN:</span> <b className="tabular tracking-wide">{b.iban}</b></p>}
                  {b.swift && <p><span style={{ color: '#8A8A8A' }}>SWIFT/BIC:</span> {b.swift}</p>}
                  {b.bank_address && <p><span style={{ color: '#8A8A8A' }}>{tx('Banka adresi', 'Bank address')}:</span> {b.bank_address}</p>}
                  {b.transfer_method && <p><span style={{ color: '#8A8A8A' }}>{tx('Gönderim yöntemi', 'Transfer method')}:</span> {b.transfer_method}</p>}
                  {b.account_no && <p><span style={{ color: '#8A8A8A' }}>{tx('Hesap no', 'Account no')}:</span> {b.account_no}</p>}
                </div>
              ))}
            </div>
          )}
          <p className="text-[10px] mt-6 text-center" style={{ color: '#A0A0A0' }}>
            {tx(`Bu döküm ${fmtDate(today, lang)} tarihi itibarıyla hazırlanmıştır. terapimedya.com`, `This statement was prepared on ${fmtDate(today, lang)}. terapimedya.com`)}
          </p>
        </div>
      )}
    </div>
  )
}
