'use server'
import { getMe } from '@/lib/auth'
import { finish } from '@/lib/actions'

export async function clockIn() {
  const { supabase } = await getMe()
  const { error } = await supabase.rpc('clock_in', { p_source: 'web' })
  finish('/', error, 'Clocked in. Have a good day!')
}

export async function clockOut() {
  const { supabase } = await getMe()
  const { error } = await supabase.rpc('clock_out')
  finish('/', error, 'Clocked out.')
}

export async function markAllRead() {
  const { supabase, profile } = await getMe()
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', profile.id).is('read_at', null)
  finish('/notifications', error)
}
