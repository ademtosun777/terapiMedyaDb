'use client'

import { Suspense, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Inbox, Building2, ClipboardList, Landmark, TrendingDown, LayoutDashboard, CircleDollarSign, List, Layers, Handshake, Gem, Nfc, Megaphone, ReceiptText, UsersRound, LogOut, Menu, X, Sun, Moon, HandCoins, UserRound, ChevronDown, ListChecks, Settings, Wallet, DollarSign } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { MeProvider, useMe, type Role } from '@/lib/me'
import { ROLE_COLOR, TINT, roleLabel } from '@/lib/format'
import { useLang, type Lang } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'
import { GlobalSearch } from '@/components/GlobalSearch'
import { PageTitle } from '@/components/PageTitle'

type Item = { href: string; label: [string, string]; icon: typeof LayoutDashboard; tint: string; roles: Role[] }

// Menu groups and per-page pastel tints, same pattern as Bondlio.
const MENU: { title: [string, string]; items: Item[] }[] = [
  {
    title: ['Çalışma', 'Work'], items: [
      { href: '/', label: ['Genel Bakış', 'Dashboard'], icon: LayoutDashboard, tint: TINT.dashboard, roles: ['admin', 'muhasebe', 'user'] },
      { href: '/talepler', label: ['Web Talepleri', 'Web Leads'], icon: Inbox, tint: TINT.dashboard, roles: ['admin', 'muhasebe', 'user'] },
    ]
  },
  {
    title: ['Kişiler', 'People'], items: [
      { href: '/musteriler', label: ['Müşteriler', 'Customers'], icon: Building2, tint: TINT.customers, roles: ['admin', 'muhasebe', 'user'] },
      { href: '/yetkililer', label: ['Firma Yetkilileri', 'Contacts'], icon: UserRound, tint: TINT.customers, roles: ['admin', 'muhasebe', 'user'] },
    ]
  },
  {
    title: ['Para', 'Money'], items: [
      { href: '/siparisler', label: ['Siparişler', 'Orders'], icon: ClipboardList, tint: TINT.orders, roles: ['admin', 'muhasebe', 'user'] },
      { href: '/tahsilatlar', label: ['Tahsilatlar', 'Payments'], icon: Wallet, tint: TINT.payments, roles: ['admin', 'muhasebe', 'user'] },
      { href: '/alinacaklar', label: ['Borçlu Listesi', 'Debtors'], icon: HandCoins, tint: TINT.payments, roles: ['admin', 'muhasebe', 'user'] },
      { href: '/giderler', label: ['Giderler', 'Expenses'], icon: TrendingDown, tint: TINT.expenses, roles: ['admin', 'muhasebe', 'user'] },

      { href: '/hesaplar', label: ['Kasa & Hesaplar', 'Cash & Accounts'], icon: Landmark, tint: TINT.accounts, roles: ['admin', 'user'] },
    ]
  },
  {
    title: ['Otomasyon', 'Automation'], items: [
      { href: '/reklam', label: ['Reklam Yönetim', 'Ad Management'], icon: Megaphone, tint: TINT.ads, roles: ['admin', 'muhasebe', 'reklamci', 'user'] },
      { href: '/reklam-gecmisi', label: ['Reklam Bütçeleri', 'Ad Budgets'], icon: List, tint: TINT.ads, roles: ['admin', 'muhasebe', 'reklamci', 'user'] },
      { href: '/borclandir', label: ['Aylık Borçlandır', 'Monthly Billing'], icon: Handshake, tint: TINT.billing, roles: ['admin', 'muhasebe'] },
      { href: '/maaslar', label: ['Maaşlar', 'Payroll'], icon: Nfc, tint: TINT.team, roles: ['admin', 'muhasebe'] },
    ]
  },
  {
    title: ['Ayarlar', 'Settings'], items: [
      { href: '/ekip', label: ['Terapi Team', 'Terapi Team'], icon: UsersRound, tint: TINT.team, roles: ['admin'] },
      { href: '/kullanicilar', label: ['Kullanıcılar & Roller', 'Users & Roles'], icon: ListChecks, tint: TINT.users, roles: ['admin'] },
      { href: '/tanimlar', label: ['Admin', 'Admin'], icon: Settings, tint: TINT.definitions, roles: ['admin'] },
    ]
  },
]
const ALL = MENU.flatMap(g => g.items)

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <MeProvider>
      <Shell>{children}</Shell>
    </MeProvider>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  const { me, loading } = useMe()
  const router = useRouter()
  const isMobile = useIsMobile()
  // null = follow the screen: open on desktop, closed on phones.
  const [open, setOpen] = useState<boolean | null>(null)
  const sidebarOpen = open ?? !isMobile
  const setSidebarOpen = (v: boolean | ((x: boolean) => boolean)) =>
    setOpen(typeof v === 'function' ? v(sidebarOpen) : v)
  const [userMenu, setUserMenu] = useState(false)
  const { lang, setLang, tx } = useLang()
  const { theme, setTheme } = useTheme()

  async function logout() {
    await createClient().auth.signOut()
    router.push('/login')
    router.refresh()
  }

  const groups = MENU
    .map(g => ({ ...g, items: g.items.filter(i => me?.role && i.roles.includes(me.role)) }))
    .filter(g => g.items.length > 0)
  const name = me?.fullName || me?.email || '—'
  const initials = name.split(/[\s@.]+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()
  const roleColor = me?.role ? ROLE_COLOR[me.role] : 'var(--muted)'

  return (
    <div className="app-shell fixed inset-0 flex overflow-hidden bg-bg">
      <Suspense fallback={null}><MenuPageTitle lang={lang} /></Suspense>
      {isMobile && sidebarOpen && <div className="fixed inset-0 z-20 bg-black/40" onClick={() => setSidebarOpen(false)} />}

      {/* Sidebar */}
      <aside className="app-side flex flex-col flex-shrink-0 shadow-sm transition-all duration-300 h-full bg-white border-r border-line"
        style={{
          width: sidebarOpen ? 240 : isMobile ? 0 : 64,
          minWidth: sidebarOpen ? 240 : isMobile ? 0 : 64,
          position: isMobile ? 'fixed' : 'relative',
          zIndex: isMobile ? 30 : 'auto',
          overflow: 'hidden',
          ...(isMobile && !sidebarOpen ? { visibility: 'hidden' as const, borderWidth: 0, boxShadow: 'none', margin: 0 } : {}),
        }}>
        {/* Same height as the header (68 px + 1 px border) so the two bottom lines meet.
            Logos start 16 px from the left, on the same line as the menu icons (32 px wide). */}
        <div className="side-head flex items-center justify-start px-4 flex-shrink-0 border-b border-line" style={{ height: 69 }}>
          {/* eslint-disable @next/next/no-img-element */}
          {sidebarOpen
            ? <img src={theme === 'ember' ? '/terapi-logo-side-light.png' : '/terapi-logo-side.png'} alt="Terapi Medya" width={208} height={52} className="shrink-0 max-w-none" style={{ width: 208, height: 52 }} />
            : !isMobile && <img src={theme === 'ember' ? '/terapi-logo-sm-light.png' : '/terapi-logo-sm.png'} alt="Terapi Medya" width={32} height={32} className="shrink-0 max-w-none" style={{ width: 32, height: 32 }} />}
          {/* eslint-enable @next/next/no-img-element */}
        </div>
        <nav className="flex-1 py-2 overflow-y-auto">
          {/* usePathname() streams in behind a boundary. */}
          <Suspense fallback={null}>
            <NavGroups groups={groups} lang={lang} sidebarOpen={sidebarOpen} onNavigate={() => isMobile && setSidebarOpen(false)} />
          </Suspense>
        </nav>
        {/* Theme switch: sun = classic (light), moon = Koyu-modern (dark). */}
        <div className={`flex flex-shrink-0 py-2 ${sidebarOpen ? 'justify-start px-4' : 'justify-center'}`}>
          <button type="button" role="switch" aria-checked={theme === 'ember'}
            aria-label={theme === 'ember' ? tx('Açık temaya geç', 'Switch to light theme') : tx('Koyu temaya geç', 'Switch to dark theme')}
            title={theme === 'ember' ? tx('Koyu-modern tema', 'Dark modern theme') : tx('Klasik tema', 'Classic theme')}
            onClick={() => setTheme(theme === 'ember' ? 'classic' : 'ember')}
            className={`relative flex h-8 shrink-0 items-center rounded-full border border-line bg-bg p-1 ${sidebarOpen ? 'w-16' : 'w-12'}`}>
            <Sun size={14} aria-hidden="true" className="absolute left-2 text-muted" />
            <Moon size={14} aria-hidden="true" className="absolute right-2 text-muted" />
            <span className={`relative z-10 grid size-6 place-items-center rounded-full bg-brand shadow transition-transform duration-300 ${theme === 'ember' ? (sidebarOpen ? 'translate-x-8' : 'translate-x-4') : 'translate-x-0'}`}
              style={{ color: 'var(--on-brand)' }}>
              {theme === 'ember' ? <Moon size={13} aria-hidden="true" /> : <Sun size={13} aria-hidden="true" />}
            </span>
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <header className="app-header bg-white px-4 py-3 flex items-center gap-3 flex-shrink-0 border-b border-line">
          <button onClick={() => setSidebarOpen(v => !v)} aria-label={tx('Menü', 'Menu')} className="p-1.5 rounded-lg flex-shrink-0 text-ink hover:bg-bg">
            {isMobile && sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="flex min-w-0 flex-1 px-1 sm:px-3"><GlobalSearch /></div>

          <div className="flex items-center gap-1 p-1 rounded-lg flex-shrink-0 bg-bg border border-line">
            {(['tr', 'en'] as const).map(l => (
              <button key={l} onClick={() => setLang(l)} className="px-2.5 py-1 rounded-md text-xs font-semibold transition-all"
                style={{ background: lang === l ? 'var(--brand)' : 'transparent', color: lang === l ? 'var(--on-brand)' : 'var(--muted)' }}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Signed-in user → menu: Profil / Çıkış */}
          <div className="relative pl-3 ml-1 flex-shrink-0 border-l border-line">
            <button onClick={() => setUserMenu(v => !v)} className="flex items-center gap-2.5 rounded-xl px-1.5 py-1 transition-colors hover:bg-bg">
              <div className="hidden sm:block text-right leading-tight">
                <p className="text-sm font-semibold text-ink">{name}</p>
                {me?.role && <p className="text-[11px] font-semibold" style={{ color: roleColor }}>{roleLabel(me.role, lang)}</p>}
              </div>
              <div className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white" style={{ background: roleColor }}>
                {initials || 'T'}
              </div>
              <ChevronDown size={14} color="color-mix(in srgb, #9CA3AF var(--im), #fff)" />
            </button>
            {userMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setUserMenu(false)} />
                <div className="absolute right-0 top-full mt-2 z-50 w-60 bg-white rounded-xl shadow-lg py-1.5 border border-line">
                  <div className="px-3 py-2 mb-1 border-b border-line">
                    <p className="text-sm font-semibold text-ink">{name}</p>
                    {me?.email && <p className="text-xs text-muted truncate">{me.email}</p>}
                    {me?.role && <p className="text-[11px] font-semibold mt-0.5" style={{ color: roleColor }}>{roleLabel(me.role, lang)}</p>}
                  </div>
                  <Link href="/profil" onClick={() => setUserMenu(false)}
                    className="flex items-center gap-2.5 px-3 py-2 text-sm text-ink hover:bg-brand-soft">
                    <UserRound size={16} /> {tx('Profilim', 'My profile')}
                  </Link>
                  <button onClick={logout} className="flex items-center gap-2.5 w-full px-3 py-2 text-sm text-brand hover:bg-brand-soft">
                    <LogOut size={16} /> {tx('Çıkış Yap', 'Log out')}
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 has-[.payroll-page]:overscroll-y-none md:p-4">
          <Suspense fallback={null}>
            <Guard loading={loading} role={me?.role ?? null} tx={tx}>{children}</Guard>
          </Suspense>
        </main>
      </div>
    </div>
  )
}

const MOBILE = '(max-width: 767px)'
function useIsMobile() {
  return useSyncExternalStore(
    cb => { const m = window.matchMedia(MOBILE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) },
    () => window.matchMedia(MOBILE).matches,
    () => false,
  )
}

/** Tab title of the menu pages. Detail pages (one customer, one contact) set their own, with the name in it. */
function MenuPageTitle({ lang }: { lang: Lang }) {
  const pathname = usePathname()
  const label: [string, string] | undefined = pathname === '/profil' ? ['Profilim', 'My profile'] : ALL.find(i => i.href === pathname)?.label
  return label ? <PageTitle>{label[lang === 'en' ? 1 : 0]}</PageTitle> : null
}

/** Shows the page only to roles that may open it; the data itself is protected by row level security. */
function Guard({ loading, role, tx, children }: {
  loading: boolean; role: Role | null; tx: (tr: string, en: string) => string; children: React.ReactNode
}) {
  const pathname = usePathname()
  if (loading) return <p className="text-sm text-muted">{tx('Yükleniyor…', 'Loading…')}</p>
  if (!role) return <p className="text-sm text-muted">{tx('Hesabınıza henüz bir rol verilmemiş. Bir yöneticiden rol atamasını isteyin.', 'Your account has no role yet. Ask an admin to give you one.')}</p>
  const page = ALL.find(i => pathname === i.href || pathname.startsWith(`${i.href}/`))
  // Reklamcılar Genel Bakış'ta durmaz, kendi panellerine yönlenir (sayfa kendisi yönlendirir).
  const allowed = !page || page.roles.includes(role) || (role === 'reklamci' && pathname === '/')
  if (!allowed) return <p className="text-sm text-muted">{tx('Bu sayfayı görme yetkiniz yok.', 'You do not have access to this page.')}</p>
  return <>{children}</>
}

function NavGroups({ groups, lang, sidebarOpen, onNavigate }: {
  groups: { title: [string, string]; items: Item[] }[]
  lang: Lang
  sidebarOpen: boolean
  onNavigate: () => void
}) {
  const pathname = usePathname()
  const i = lang === 'en' ? 1 : 0
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`)
  return (
    <>
      {groups.map(group => (
        <div key={group.title[0]} className="mb-2 pb-2 border-b border-hairline last:border-0">
          {group.items.map(item => {
            const active = isActive(item.href)
            const Icon = item.icon
            return (
              <Link key={item.href} href={item.href} onClick={onNavigate}
                title={sidebarOpen ? undefined : item.label[i]}
                className={`${active ? 'nav-active ' : ''}flex items-center gap-3 px-2 py-1 mx-2 rounded-xl mb-0.5 transition-all`}
                style={active ? { background: 'var(--brand)', color: 'var(--on-brand)' } : { color: 'color-mix(in srgb, #4A4A4A var(--im), #fff)' }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.background = document.documentElement.dataset.theme === 'ember' ? 'rgba(255,240,225,.07)' : item.tint }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}>
                <span className="nav-ico w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
                  style={{ background: active ? 'rgba(255,255,255,0.18)' : item.tint }}>
                  <Icon size={16} />
                </span>
                {sidebarOpen && <span className="text-sm font-medium whitespace-nowrap">{item.label[i]}</span>}
              </Link>
            )
          })}
        </div>
      ))}
    </>
  )
}
