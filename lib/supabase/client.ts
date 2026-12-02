import { createBrowserClient } from '@supabase/ssr'

/** Browser client: acts as the signed-in user, so row level security decides what it can see and do. */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  )
}
