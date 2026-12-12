import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import type { Profile } from '@/lib/types'

/** Current user, profile and permissions. Cached per request. */
export const getMe = cache(async () => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: profile }, { count: reports }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).single(),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('manager_id', user.id),
  ])
  if (!profile) redirect('/login')

  const isHR = profile.role === 'hr' || profile.role === 'admin'
  return {
    supabase,
    user,
    profile: profile as Profile,
    isHR,
    isAdmin: profile.role === 'admin',
    isApprover: isHR || (reports ?? 0) > 0,
  }
})

export async function requireHR() {
  const me = await getMe()
  if (!me.isHR) redirect('/')
  return me
}
