'use client'

import { createContext, useContext, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

export type Role = 'admin' | 'muhasebe' | 'reklamci' | 'user'

export type Me = {
  id: string
  email: string | null
  fullName: string | null
  role: Role | null          // null = the login has no profile yet
  teamMemberId: number | null
}

const MeContext = createContext<{ me: Me | null; loading: boolean }>({ me: null, loading: true })

export function MeProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const supabase = createClient()
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { setLoading(false); return }
      const { data } = await supabase
        .from('profiles')
        .select('role, full_name, email, team_member_id')
        .eq('id', user.id)
        .maybeSingle()
      setMe({
        id: user.id,
        email: data?.email ?? user.email ?? null,
        fullName: data?.full_name ?? null,
        role: (data?.role as Role) ?? null,
        teamMemberId: data?.team_member_id ?? null,
      })
      setLoading(false)
    })()
  }, [])

  return <MeContext.Provider value={{ me, loading }}>{children}</MeContext.Provider>
}

export function useMe() {
  return useContext(MeContext)
}

export const canFinance = (r: Role | null | undefined) => r === 'admin' || r === 'muhasebe'
