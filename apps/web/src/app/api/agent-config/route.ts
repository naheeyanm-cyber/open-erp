import { NextResponse } from 'next/server'

/**
 * Public bootstrap for the desktop agent: the employee types the company's ERP URL once,
 * and the agent learns which Supabase project to talk to. The anon key is public by design;
 * all access is enforced by RLS after the employee signs in.
 */
export function GET() {
  return NextResponse.json(
    { supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
    { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' } },
  )
}
