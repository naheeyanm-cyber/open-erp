'use server'
import { getMe } from '@/lib/auth'
import { finish, str } from '@/lib/actions'

export async function createRequest(fd: FormData) {
  const { supabase, profile, isHR } = await getMe()
  const toEmployee = isHR && fd.get('direction') === 'hr_to_employee'
  const { error } = await supabase.from('document_requests').insert({
    direction: toEmployee ? 'hr_to_employee' : 'employee_to_hr',
    employee_id: toEmployee ? str(fd, 'employee_id') : profile.id,
    requested_by: profile.id,
    category: str(fd, 'category') ?? 'other',
    title: str(fd, 'title'),
    details: str(fd, 'details'),
    due_date: str(fd, 'due_date'),
  })
  finish('/requests', error, toEmployee ? 'Request sent to employee.' : 'Request sent to HR.')
}

export async function closeRequest(fd: FormData) {
  const { supabase } = await getMe()
  const status = fd.get('status') === 'rejected' ? 'rejected' : 'cancelled'
  const { error } = await supabase
    .from('document_requests')
    .update({ status, response_note: str(fd, 'note'), updated_at: new Date().toISOString() })
    .eq('id', Number(fd.get('id')))
  finish('/requests', error)
}
