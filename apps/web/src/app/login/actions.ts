'use server'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { finish, str } from '@/lib/actions'

export async function signIn(fd: FormData) {
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email: str(fd, 'email') ?? '', password: str(fd, 'password') ?? '' })
  if (error) finish('/login', error)
  redirect('/')
}

export async function signUp(fd: FormData) {
  const supabase = await createClient()
  const origin = (await headers()).get('origin')
  const { data, error } = await supabase.auth.signUp({
    email: str(fd, 'email') ?? '',
    password: str(fd, 'password') ?? '',
    options: { data: { full_name: str(fd, 'full_name') }, emailRedirectTo: `${origin}/auth/callback` },
  })
  if (error) finish('/login', error)
  if (data.session) redirect('/')
  finish('/login', null, 'Check your email to confirm your account.')
}

export async function sendMagicLink(fd: FormData) {
  const supabase = await createClient()
  const origin = (await headers()).get('origin')
  const { error } = await supabase.auth.signInWithOtp({
    email: str(fd, 'email') ?? '',
    options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: false },
  })
  finish('/login', error, 'Sign-in link sent. Check your inbox.')
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}
