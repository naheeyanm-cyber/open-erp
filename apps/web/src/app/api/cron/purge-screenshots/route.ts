import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

const RETENTION_DAYS = Number(process.env.SCREENSHOT_RETENTION_DAYS ?? 90)

/**
 * Deletes screenshots older than the retention window (files + rows).
 * Vercel Cron calls this daily (see vercel.json). On Netlify, use the scheduled function in netlify/functions.
 */
export async function GET(request: NextRequest) {
  if (request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse('Unauthorized', { status: 401 })
  }
  const supabase = createAdminClient()
  const cutoff = new Date(Date.now() - RETENTION_DAYS * 864e5).toISOString()
  let deleted = 0

  for (;;) {
    const { data, error } = await supabase.from('screenshots').select('id, storage_path').lt('captured_at', cutoff).limit(500)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data.length) break
    await supabase.storage.from('screenshots').remove(data.map((d) => d.storage_path))
    await supabase.from('screenshots').delete().in('id', data.map((d) => d.id))
    deleted += data.length
  }
  return NextResponse.json({ deleted })
}
