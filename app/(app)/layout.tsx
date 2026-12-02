'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { LayoutDashboard, Megaphone, ReceiptText, UsersRound, LogOut, Menu, X, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { MeProvider, useMe, type Role } from '@/lib/me'
import { ROLE_LABEL } from '@/lib/format'

type Item = { href: string; label: string; icon: typeof LayoutDashboard; roles: Role[] }

const MENU: Item[] = [
  { href: '/', label: 'Genel Bakış', icon: LayoutDashboard, roles: ['admin', 'muhasebe', 'user'] },
  { href: '/reklam', label: 'Reklamcı Paneli', icon: Megaphone, roles: ['admin', 'muhasebe', 'reklamci', 'user'] },
  { href: '/borclandir', label: 'Aylık Borçlandır', icon: ReceiptText, roles: ['admin', 'muhasebe'] },
  { href: '/kullanicilar', label: 'Kullanıcılar', icon: UsersRound, roles: ['admin'] },
]

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <MeProvider>
      <Shell>{children}</Shell>
    </MeProvider>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  const { me, loading } = useMe()
  const pathname = usePathname()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)

  const items = MENU.filter(i => me?.role && i.roles.includes(me.role))
  const current = MENU.find(i => (i.href === '/' ? pathname === '/' : pathname.startsWith(i.href)))
  // Reklamcılar Genel Bakış'ı göremez; doğrudan kendi panellerini açarlar.
  const allowed = !current || (me?.role && current.roles.includes(me.role)) || (me?.role === 'reklamci' && pathname === '/')

  async function logout() {
    await createClient().auth.signOut()
    router.push('/login')
    router.refresh()
  }

  // On desktop the menu can be narrowed to icons only; on phones it is a drawer.
  const hide = collapsed ? 'md:hidden' : ''

  const nav = (
    <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
      {items.map(i => {
        const active = i === current
        const Icon = i.icon
        return (
          <Link key={i.href} href={i.href} onClick={() => setOpen(false)} title={collapsed ? i.label : undefined}
            className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium ${collapsed ? 'md:justify-center md:px-0' : ''}
              ${active ? 'bg-brand text-white' : 'hover:bg-brand-soft'}`}>
            <Icon size={17} className="shrink-0" /> <span className={hide}>{i.label}</span>
          </Link>
        )
      })}
    </nav>
  )

  return (
    <div className="flex h-screen overflow-hidden">
      {open && <div className="fixed inset-0 z-20 bg-black/30 md:hidden" onClick={() => setOpen(false)} />}
      <aside className={`fixed md:static z-30 inset-y-0 left-0 w-60 ${collapsed ? 'md:w-16' : ''} shrink-0 bg-white border-r border-line flex flex-col
        transition-all ${open ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`}>
        <div className={`flex items-center h-16 px-4 border-b border-line ${collapsed ? 'md:justify-center md:px-2' : ''}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/terapi-logo-side.png" alt="Terapi Medya" width={200} height={50} className={`h-10 w-auto ${hide}`} />
          {collapsed && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/terapi-logo-sm.png" alt="Terapi Medya" width={50} height={50} className="hidden md:block h-9 w-9" />
          )}
        </div>
        {nav}
        <div className="p-3 border-t border-line space-y-0.5">
          <div className={`px-3 py-2 ${hide}`}>
            <p className="text-sm font-medium truncate">{me?.fullName || me?.email || '—'}</p>
            <p className="text-xs text-muted">{me?.role ? ROLE_LABEL[me.role] : ''}</p>
          </div>
          <button onClick={logout} title={collapsed ? 'Çıkış yap' : undefined}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-red-50 ${collapsed ? 'md:justify-center md:px-0' : ''}`}>
            <LogOut size={17} className="shrink-0" /> <span className={hide}>Çıkış yap</span>
          </button>
          <button onClick={() => setCollapsed(v => !v)} aria-label={collapsed ? 'Menüyü genişlet' : 'Menüyü daralt'}
            title={collapsed ? 'Menüyü genişlet' : 'Menüyü daralt'}
            className={`hidden md:flex w-full items-center gap-3 px-3 py-2 rounded-lg text-sm text-muted hover:bg-bg ${collapsed ? 'justify-center px-0' : ''}`}>
            {collapsed ? <PanelLeftOpen size={17} /> : <><PanelLeftClose size={17} /> Daralt</>}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="md:hidden flex items-center gap-3 px-4 py-3 bg-white border-b border-line">
          <button aria-label="Menü" onClick={() => setOpen(v => !v)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/terapi-logo-sm.png" alt="" width={50} height={50} className="h-7 w-7" />
          <span className="font-semibold">{current?.label ?? 'Terapi Medya'}</span>
        </header>
        <main className="flex-1 overflow-y-auto p-4 md:p-6">
          {loading ? <p className="text-sm text-muted">Yükleniyor…</p>
            : !me?.role ? (
              <p className="text-sm text-muted">Hesabınıza henüz bir rol verilmemiş. Bir yöneticiden rol atamasını isteyin.</p>
            ) : !allowed ? (
              <p className="text-sm text-muted">Bu sayfayı görme yetkiniz yok.</p>
            ) : children}
        </main>
      </div>
    </div>
  )
}
