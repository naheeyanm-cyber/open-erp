import { requireHR } from '@/lib/auth'
import { Card, Field, Flash, PageHeader, Table, Td, type SP } from '@/components/ui'
import { Submit } from '@/components/submit'
import { fmtDate } from '@/lib/format'
import type { Profile } from '@/lib/types'
import { addHoliday, addLeaveType, inviteEmployee, removeHoliday, saveSettings, setAllocation, updateEmployee } from './actions'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const ROLES = ['employee', 'manager', 'hr', 'admin']

export default async function AdminPage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase } = await requireHR()
  const [{ data: s }, { data: people }, { data: types }, { data: holidays }] = await Promise.all([
    supabase.from('settings').select('*').single(),
    supabase.from('profiles').select('*').order('full_name'),
    supabase.from('leave_types').select('*').order('id'),
    supabase.from('holidays').select('*').gte('day', `${new Date().getFullYear()}-01-01`).order('day'),
  ])
  const staff = (people ?? []) as Profile[]
  const year = new Date().getFullYear()

  return (
    <>
      <PageHeader title="Admin" subtitle="Company settings, people, leave policy and holidays." />
      <Flash params={params} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Company & working hours">
          <form action={saveSettings} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Company name"><input name="company_name" defaultValue={s?.company_name} className="input" /></Field>
              <Field label="Time zone" hint="IANA name, e.g. Asia/Dubai"><input name="timezone" defaultValue={s?.timezone} className="input" /></Field>
              <Field label="Work starts"><input type="time" name="work_start_time" defaultValue={s?.work_start_time?.slice(0, 5)} className="input" /></Field>
              <Field label="Work ends"><input type="time" name="work_end_time" defaultValue={s?.work_end_time?.slice(0, 5)} className="input" /></Field>
              <Field label="Late after (grace, minutes)"><input type="number" min="0" name="late_grace_minutes" defaultValue={s?.late_grace_minutes} className="input" /></Field>
              <Field label="Idle after (minutes)"><input type="number" min="1" name="idle_threshold_minutes" defaultValue={(s?.idle_threshold_seconds ?? 300) / 60} className="input" /></Field>
              <Field label="Screenshot every (minutes)" hint="0 turns screenshots off"><input type="number" min="0" name="screenshot_interval_minutes" defaultValue={s?.screenshot_interval_minutes} className="input" /></Field>
              <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name="track_websites" defaultChecked={s?.track_websites} /> Track apps & websites</label>
            </div>
            <Field label="Work days">
              <div className="flex flex-wrap gap-3 text-sm">
                {DAYS.map((d, i) => (
                  <label key={d} className="flex items-center gap-1"><input type="checkbox" name="work_days" value={i + 1} defaultChecked={s?.work_days?.includes(i + 1)} /> {d}</label>
                ))}
              </div>
            </Field>
            <Submit>Save settings</Submit>
          </form>
        </Card>

        <div className="space-y-4">
          <Card title="Invite employee">
            <form action={inviteEmployee} className="flex flex-wrap gap-2">
              <input name="full_name" placeholder="Full name" className="input flex-1" />
              <input name="email" type="email" required placeholder="email@company.com" className="input flex-1" />
              <Submit>Invite</Submit>
            </form>
          </Card>

          <Card title="Leave types">
            <ul className="mb-3 space-y-1 text-sm">
              {(types ?? []).map((t) => (
                <li key={t.id} className="flex justify-between"><span>{t.name}{t.is_paid ? '' : ' (unpaid)'}</span><span className="text-muted">{Number(t.default_days)} days/yr</span></li>
              ))}
            </ul>
            <form action={addLeaveType} className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <input name="name" required placeholder="e.g. Maternity" className="input flex-1" />
              <input name="default_days" type="number" step="0.5" min="0" defaultValue="0" className="input w-20" />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="is_paid" defaultChecked /> paid</label>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="requires_document" /> doc</label>
              <Submit variant="ghost">Add</Submit>
            </form>
            <form action={setAllocation} className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <span className="w-full text-xs text-muted">Override one employee&apos;s allowance</span>
              <select name="employee_id" className="input flex-1">{staff.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
              <select name="leave_type_id" className="input w-auto">{(types ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
              <input name="year" type="number" defaultValue={year} className="input w-24" />
              <input name="days" type="number" step="0.5" min="0" required placeholder="days" className="input w-20" />
              <Submit variant="ghost">Set</Submit>
            </form>
          </Card>

          <Card title={`Holidays ${year}`}>
            <ul className="mb-3 space-y-1 text-sm">
              {(holidays ?? []).map((h) => (
                <li key={h.day} className="flex items-center justify-between">
                  <span>{fmtDate(h.day)} · {h.name}</span>
                  <form action={removeHoliday}><input type="hidden" name="day" value={h.day} /><button className="text-xs text-muted hover:text-rose-600">Remove</button></form>
                </li>
              ))}
            </ul>
            <form action={addHoliday} className="flex gap-2 border-t border-line pt-3">
              <input type="date" name="day" required className="input w-auto" />
              <input name="name" required placeholder="Holiday name" className="input flex-1" />
              <Submit variant="ghost">Add</Submit>
            </form>
          </Card>
        </div>
      </div>

      <Card title={`People (${staff.length})`} className="mt-4">
        <Table head={['Name', 'Role', 'Title / dept', 'Manager', 'Starts', 'Active', '']}>
          {staff.map((p) => (
            <tr key={p.id}>
              <Td>
                <form id={`emp-${p.id}`} action={updateEmployee}><input type="hidden" name="id" value={p.id} /></form>
                <input form={`emp-${p.id}`} name="full_name" defaultValue={p.full_name} className="input" />
                <div className="mt-0.5 text-xs text-muted">{p.email}</div>
              </Td>
              <Td>
                <select form={`emp-${p.id}`} name="role" defaultValue={p.role} className="input w-auto">{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
              </Td>
              <Td>
                <input form={`emp-${p.id}`} name="job_title" defaultValue={p.job_title ?? ''} placeholder="Title" className="input mb-1" />
                <input form={`emp-${p.id}`} name="department" defaultValue={p.department ?? ''} placeholder="Department" className="input" />
              </Td>
              <Td>
                <select form={`emp-${p.id}`} name="manager_id" defaultValue={p.manager_id ?? ''} className="input w-auto">
                  <option value="">—</option>
                  {staff.filter((m) => m.id !== p.id).map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
                </select>
              </Td>
              <Td><input form={`emp-${p.id}`} type="time" name="work_start_time" defaultValue={p.work_start_time?.slice(0, 5) ?? ''} className="input w-auto" title="Leave blank for company default" /></Td>
              <Td><input form={`emp-${p.id}`} type="checkbox" name="is_active" defaultChecked={p.is_active} /></Td>
              <Td><button form={`emp-${p.id}`} className="btn btn-ghost btn-sm">Save</button></Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  )
}
