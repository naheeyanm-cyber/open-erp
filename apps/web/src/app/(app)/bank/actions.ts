'use server'
import { getMe, requireHR } from '@/lib/auth'
import { finish, str } from '@/lib/actions'

export async function saveBank(fd: FormData) {
  const { supabase, profile } = await getMe()
  const id = Number(fd.get('id')) || null
  const row = {
    employee_id: profile.id,
    bank_name: str(fd, 'bank_name'),
    account_holder: str(fd, 'account_holder'),
    account_number: str(fd, 'account_number')?.replace(/\s+/g, ''),
    iban: str(fd, 'iban')?.replace(/\s+/g, '').toUpperCase() ?? null,
    swift_code: str(fd, 'swift_code')?.toUpperCase() ?? null,
    branch: str(fd, 'branch'),
    is_primary: true,
  }
  if (!row.bank_name || !row.account_holder || !row.account_number) finish('/bank', { message: 'Bank, account holder and account number are required' })

  // Only one primary account per employee
  await supabase.from('bank_accounts').update({ is_primary: false }).eq('employee_id', profile.id).neq('id', id ?? -1)
  const { error } = id
    ? await supabase.from('bank_accounts').update(row).eq('id', id)
    : await supabase.from('bank_accounts').insert(row)
  finish('/bank', error, 'Saved. HR will verify the new details before the next payroll.')
}

export async function deleteBank(fd: FormData) {
  const { supabase } = await getMe()
  const { error } = await supabase.from('bank_accounts').delete().eq('id', Number(fd.get('id')))
  finish('/bank', error)
}

export async function verifyBank(fd: FormData) {
  const { supabase, profile } = await requireHR()
  const { error } = await supabase
    .from('bank_accounts')
    .update({ verified_by: profile.id, verified_at: new Date().toISOString() })
    .eq('id', Number(fd.get('id')))
  finish('/bank', error, 'Marked as verified.')
}
