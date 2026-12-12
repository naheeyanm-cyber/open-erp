import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const toLogin = (origin: string, key: 'ok' | 'error', msg: string) =>
  NextResponse.redirect(`${origin}/login?${key}=${encodeURIComponent(msg)}`)

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)

  // Supabase rejected the link before reaching us (already used, expired, or pre-opened by an email scanner)
  if (searchParams.get('error_code') === 'otp_expired') {
    return toLogin(origin, 'error', 'That email link was already used or has expired. If you confirmed your email, just sign in with your password — or request a new sign-in link.')
  }
  if (searchParams.get('error')) {
    return toLogin(origin, 'error', searchParams.get('error_description') ?? 'Sign-in link is invalid')
  }

  const code = searchParams.get('code')
  if (!code) return toLogin(origin, 'error', 'Sign-in link is invalid')

  const supabase = await createClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (!error) return NextResponse.redirect(`${origin}/`)

  // Supabase has already verified the email by the time it sends a code. Exchange fails when the
  // link is opened in a different browser than the one that signed up, so just ask them to sign in.
  return toLogin(origin, 'ok', 'Email confirmed. Sign in with your password to continue.')
}
