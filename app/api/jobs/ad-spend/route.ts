import { handleSchedule } from '@vercel/schedules'
import { runImport } from '@/lib/ad-import/run'
import { istanbulDay } from '@/lib/ad-import/panels'
import { shiftPeriod } from '@/lib/format'
import { supabaseAdmin } from '@/lib/supabase/admin'

export const maxDuration = 300

// Runs on the 1st of the month (vercel.json) and imports the month that just ended.
// The later runs of the day only do something when no earlier one went through cleanly.
export const POST = handleSchedule(async () => {
  const db = supabaseAdmin()
  if (!db) throw new Error('SUPABASE_SECRET_KEY is missing')
  const period = shiftPeriod(`${istanbulDay().slice(0, 7)}-01`, -1)
  const { data, error } = await db.from('ad_import_runs').select('id').eq('period', period).eq('ok', true).limit(1)
  if (error) throw new Error(error.message)
  if (data.length) return
  const { ok, details } = await runImport(db, period, null)
  console.log(`ad-spend ${period} ok=${ok} results=${details.results.length} errors=${details.errors.join(' | ')}`)
})
