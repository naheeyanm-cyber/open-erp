import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

const csv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`

/** HR-only CSV of primary salary accounts for payroll upload. RLS restricts rows to HR anyway. */
export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new NextResponse('Unauthorized', { status: 401 })
  const { data: isHR } = await supabase.rpc('is_hr')
  if (!isHR) return new NextResponse('Forbidden', { status: 403 })

  const { data, error } = await supabase
    .from('bank_accounts')
    .select('bank_name, account_holder, account_number, iban, swift_code, branch, verified_at, employee:profiles!bank_accounts_employee_id_fkey(full_name, email)')
    .eq('is_primary', true)
  if (error) return new NextResponse(error.message, { status: 500 })

  const header = ['Employee', 'Email', 'Bank', 'Account holder', 'Account number', 'IBAN', 'SWIFT', 'Branch', 'Verified']
  const rows = (data ?? []).map((r) => {
    const e = r.employee as unknown as { full_name: string; email: string } | null
    return [e?.full_name, e?.email, r.bank_name, r.account_holder, r.account_number, r.iban, r.swift_code, r.branch, r.verified_at ? 'yes' : 'no']
  })
  const body = [header, ...rows].map((r) => r.map(csv).join(',')).join('\n')
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="salary-accounts-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
