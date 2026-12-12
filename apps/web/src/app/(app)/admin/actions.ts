'use server'
import { headers } from 'next/headers'
import { requireHR } from '@/lib/auth'
import { finish, str } from '@/lib/actions'
import { createAdminClient } from '@/lib/supabase/admin'

export async function saveSettings(fd: FormData) {
  const { supabase } = await requireHR()
  const { error } = await supabase
    .from('settings')
    .update({
      company_name: str(fd, 'company_name'),
      timezone: str(fd, 'timezone'),
      work_start_time: str(fd, 'work_start_time'),
      work_end_time: str(fd, 'work_end_time'),
      late_grace_minutes: Number(fd.get('late_grace_minutes')),
      work_days: fd.getAll('work_days').map(Number),
      screenshot_interval_minutes: Number(fd.get('screenshot_interval_minutes')),
      idle_threshold_seconds: Number(fd.get('idle_threshold_minutes')) * 60,
      track_websites: fd.get('track_websites') === 'on',
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1)
  finish('/admin', error, 'Settings saved.')
}

export async function updateEmployee(fd: FormData) {
  const { supabase, isAdmin } = await requireHR()
  const role = str(fd, 'role')
  if (role === 'admin' && !isAdmin) finish('/admin', { message: 'Only admins can grant admin' })
  const { error } = await supabase
    .from('profiles')
    .update({
      full_name: str(fd, 'full_name'),
      role,
      job_title: str(fd, 'job_title'),
      department: str(fd, 'department'),
      manager_id: str(fd, 'manager_id'),
      work_start_time: str(fd, 'work_start_time'),
      is_active: fd.get('is_active') === 'on',
    })
    .eq('id', String(fd.get('id')))
  finish('/admin', error, 'Employee updated.')
}

export async function inviteEmployee(fd: FormData) {
  await requireHR()
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) finish('/admin', { message: 'Set SUPABASE_SERVICE_ROLE_KEY to send invites' })
  const origin = (await headers()).get('origin')
  const { error } = await createAdminClient().auth.admin.inviteUserByEmail(String(fd.get('email')), {
    data: { full_name: str(fd, 'full_name') },
    redirectTo: `${origin}/auth/callback`,
  })
  finish('/admin', error, 'Invite sent.')
}

export async function addLeaveType(fd: FormData) {
  const { supabase } = await requireHR()
  const { error } = await supabase.from('leave_types').insert({
    name: str(fd, 'name'),
    default_days: Number(fd.get('default_days')),
    is_paid: fd.get('is_paid') === 'on',
    requires_document: fd.get('requires_document') === 'on',
  })
  finish('/admin', error, 'Leave type added.')
}

export async function setAllocation(fd: FormData) {
  const { supabase } = await requireHR()
  const { error } = await supabase.from('leave_allocations').upsert({
    employee_id: String(fd.get('employee_id')),
    leave_type_id: Number(fd.get('leave_type_id')),
    year: Number(fd.get('year')),
    days: Number(fd.get('days')),
  })
  finish('/admin', error, 'Allocation saved.')
}

export async function addHoliday(fd: FormData) {
  const { supabase } = await requireHR()
  const { error } = await supabase.from('holidays').upsert({ day: str(fd, 'day'), name: str(fd, 'name') })
  finish('/admin', error, 'Holiday saved.')
}

export async function removeHoliday(fd: FormData) {
  const { supabase } = await requireHR()
  const { error } = await supabase.from('holidays').delete().eq('day', String(fd.get('day')))
  finish('/admin', error)
}
