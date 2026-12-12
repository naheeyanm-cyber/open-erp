'use server'
import { getMe, requireHR } from '@/lib/auth'
import { finish, str } from '@/lib/actions'

export async function requestAdvance(fd: FormData) {
  const { supabase, profile } = await getMe()
  const amount = Number(fd.get('amount'))
  if (!(amount > 0)) finish('/advances', { message: 'Enter an amount greater than zero' })
  const { count } = await supabase
    .from('salary_advances')
    .select('id', { count: 'exact', head: true })
    .eq('employee_id', profile.id)
    .in('status', ['pending', 'approved', 'disbursed'])
  if (count) finish('/advances', { message: 'You already have an open advance. Repay it before requesting another.' })

  const { error } = await supabase.from('salary_advances').insert({
    employee_id: profile.id,
    amount,
    currency: str(fd, 'currency') ?? 'USD',
    installments: Number(fd.get('installments') ?? 1),
    reason: str(fd, 'reason'),
  })
  finish('/advances', error, 'Advance requested. HR has been notified.')
}

export async function cancelAdvance(fd: FormData) {
  const { supabase } = await getMe()
  const { error } = await supabase.from('salary_advances').update({ status: 'cancelled' }).eq('id', Number(fd.get('id')))
  finish('/advances', error)
}

export async function decideAdvance(fd: FormData) {
  const { supabase, profile } = await requireHR()
  const decision = String(fd.get('decision'))
  const patch: Record<string, unknown> = { decision_note: str(fd, 'note'), decided_by: profile.id, decided_at: new Date().toISOString() }
  if (decision === 'approve') patch.status = 'approved'
  else if (decision === 'reject') patch.status = 'rejected'
  else if (decision === 'disburse') Object.assign(patch, { status: 'disbursed', disbursed_on: new Date().toISOString().slice(0, 10) })
  const { error } = await supabase.from('salary_advances').update(patch).eq('id', Number(fd.get('id')))
  finish('/advances', error, 'Updated.')
}

export async function recordRepayment(fd: FormData) {
  const { supabase } = await requireHR()
  const { error } = await supabase.from('advance_repayments').insert({
    advance_id: Number(fd.get('advance_id')),
    amount: Number(fd.get('amount')),
    paid_on: str(fd, 'paid_on') ?? undefined,
    note: str(fd, 'note'),
  })
  finish('/advances', error, 'Repayment recorded.')
}
