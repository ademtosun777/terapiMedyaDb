import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

// Keeps the Supabase session fresh and sends anyone not signed in to /login.
export async function proxy(request: NextRequest) {
  // Claude's connector signs in with its own token (app/mcp/route.ts), not with the session cookie.
  const { pathname } = request.nextUrl
  if (pathname === '/mcp' || pathname.startsWith('/.well-known/')) return NextResponse.next()

  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(list) {
          list.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    },
  )

  const { data: { user } } = await supabase.auth.getUser()

  if (!user && !request.nextUrl.pathname.startsWith('/login') && !request.nextUrl.pathname.startsWith('/api/public/')) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    // Come back to the Claude connection request after signing in.
    if (pathname === '/oauth/consent') url.searchParams.set('authorization_id', request.nextUrl.searchParams.get('authorization_id') ?? '')
    return NextResponse.redirect(url)
  }
  return response
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.png|.*\\.svg|.*\\.ico).*)'],
}
