'use server'
import { getMe } from '@/lib/auth'
import { finish, str } from '@/lib/actions'

export async function requestLeave(fd: FormData) {
  const { supabase, profile } = await getMe()
  const start = str(fd, 'start_date')
  const end = str(fd, 'end_date') ?? start
  const halfDay = fd.get('half_day') === 'on'
  if (!start) finish('/leave', { message: 'Pick a start date' })
  if (halfDay && end !== start) finish('/leave', { message: 'A half day must start and end on the same date' })

  const typeId = Number(fd.get('leave_type_id'))
  const { data: bal } = await supabase.from('leave_balances').select('*').eq('employee_id', profile.id).eq('leave_type_id', typeId).maybeSingle()
  const { data: days } = await supabase.rpc('working_days', { d1: start, d2: end })
  const requested = halfDay ? 0.5 : Number(days ?? 0)
  if (requested === 0) finish('/leave', { message: 'Those dates are all weekends or holidays' })

  const { data: type } = await supabase.from('leave_types').select('is_paid').eq('id', typeId).single()
  if (type?.is_paid && bal && requested > Number(bal.allocated) - Number(bal.used) - Number(bal.pending)) {
    finish('/leave', { message: `Not enough ${bal.leave_type} leave: ${Number(bal.allocated) - Number(bal.used) - Number(bal.pending)} day(s) available` })
  }

  const { error } = await supabase.from('leave_requests').insert({
    employee_id: profile.id,
    leave_type_id: typeId,
    start_date: start,
    end_date: end,
    half_day: halfDay,
    reason: str(fd, 'reason'),
  })
  finish('/leave', error, 'Leave requested. Your manager and HR have been notified.')
}

export async function cancelLeave(fd: FormData) {
  const { supabase } = await getMe()
  const { error } = await supabase.from('leave_requests').update({ status: 'cancelled' }).eq('id', Number(fd.get('id')))
  finish('/leave', error, 'Request cancelled.')
}

export async function decideLeave(fd: FormData) {
  const { supabase } = await getMe()
  const status = fd.get('decision') === 'approve' ? 'approved' : 'rejected'
  const { error } = await supabase
    .from('leave_requests')
    .update({ status, decision_note: str(fd, 'note') })
    .eq('id', Number(fd.get('id')))
    .eq('status', 'pending')
  finish('/leave', error, `Request ${status}.`)
}
