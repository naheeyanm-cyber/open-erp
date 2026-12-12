import Link from 'next/link'
import { getMe } from '@/lib/auth'
import { Badge, Card, Empty, Flash, PageHeader, Stat, type SP } from '@/components/ui'
import { Submit } from '@/components/submit'
import { fmtDateTime, fmtDuration, fmtTime, todayIn } from '@/lib/format'
import { clockIn, clockOut } from './actions'

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase, profile, isApprover, isHR } = await getMe()
  const { data: settings } = await supabase.from('settings').select('*').single()
  const today = todayIn(settings?.timezone ?? 'UTC')
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString()

  const [att, balances, sessions, notes, docReqs, pendingLeave, pendingAdv, lunch] = await Promise.all([
    supabase.from('attendance').select('*').eq('employee_id', profile.id).eq('work_date', today).maybeSingle(),
    supabase.from('leave_balances').select('*').eq('employee_id', profile.id),
    supabase.from('work_sessions').select('active_seconds').eq('employee_id', profile.id).gte('started_at', weekAgo),
    supabase.from('notifications').select('*').eq('user_id', profile.id).order('created_at', { ascending: false }).limit(6),
    supabase.from('document_requests').select('id', { count: 'exact', head: true }).eq('employee_id', profile.id).eq('direction', 'hr_to_employee').eq('status', 'open'),
    isApprover ? supabase.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending').neq('employee_id', profile.id) : Promise.resolve({ count: 0 }),
    isHR ? supabase.from('salary_advances').select('id', { count: 'exact', head: true }).eq('status', 'pending') : Promise.resolve({ count: 0 }),
    supabase.from('forms').select('id, title, form_responses(id, response_date, answers)').eq('daily', true).eq('is_active', true).eq('form_responses.employee_id', profile.id).eq('form_responses.response_date', today),
  ])

  const a = att.data
  const weekSeconds = (sessions.data ?? []).reduce((s, r) => s + (r.active_seconds ?? 0), 0)

  return (
    <>
      <PageHeader title={`Hi, ${profile.full_name.split(' ')[0] || 'there'}`} subtitle={new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} />
      <Flash params={params} />

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Today" className="md:col-span-1">
          {a?.check_in ? (
            <div className="space-y-1 text-sm">
              <div className="flex items-center gap-2">
                In at <strong>{fmtTime(a.check_in)}</strong>
                {a.late_minutes > 0 ? <Badge tone="late">{a.late_minutes} min late</Badge> : <Badge tone="present">on time</Badge>}
              </div>
              {a.check_out && <div>Out at <strong>{fmtTime(a.check_out)}</strong></div>}
            </div>
          ) : (
            <p className="text-sm text-muted">You haven&apos;t clocked in. Work starts at {(profile.work_start_time ?? settings?.work_start_time ?? '09:00').slice(0, 5)}.</p>
          )}
          <form className="mt-4" action={!a?.check_in || a.check_out ? clockIn : clockOut}>
            {!a?.check_in || a.check_out ? <Submit>Clock in</Submit> : <Submit variant="ghost">Clock out</Submit>}
          </form>
          <p className="mt-3 text-xs text-muted">The desktop agent clocks you in automatically when you start tracking.</p>
        </Card>

        <div className="grid grid-cols-2 gap-4 md:col-span-2">
          <Stat label="Tracked (7 days)" value={fmtDuration(weekSeconds)} />
          <Stat label="Docs HR needs" value={docReqs.count ?? 0} hint={docReqs.count ? 'See document requests' : 'All caught up'} />
          {isApprover && <Stat label="Leave to approve" value={pendingLeave.count ?? 0} />}
          {isHR && <Stat label="Advances to review" value={pendingAdv.count ?? 0} />}
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card title="Leave balance" action={<Link href="/leave" className="link text-sm">Request leave</Link>}>
          <div className="grid grid-cols-2 gap-3">
            {(balances.data ?? []).map((b) => (
              <div key={b.leave_type_id} className="rounded-lg bg-bg p-3">
                <div className="text-xs text-muted">{b.leave_type}</div>
                <div className="text-lg font-semibold tabular-nums">
                  {Number(b.allocated) - Number(b.used)}
                  <span className="text-sm font-normal text-muted"> / {Number(b.allocated)}</span>
                </div>
                {Number(b.pending) > 0 && <div className="text-xs text-amber-600">{Number(b.pending)} pending</div>}
              </div>
            ))}
          </div>
        </Card>

        <Card title="Today's forms" action={<Link href="/forms" className="link text-sm">All forms</Link>}>
          {(lunch.data ?? []).length === 0 ? (
            <Empty>No daily forms.</Empty>
          ) : (
            <ul className="space-y-2">
              {(lunch.data ?? []).map((f) => {
                const r = f.form_responses?.[0]
                return (
                  <li key={f.id} className="flex items-center justify-between rounded-lg bg-bg px-3 py-2 text-sm">
                    <span>{f.title}</span>
                    {r ? <Badge tone="approved">submitted</Badge> : <Link href={`/forms/${f.id}`} className="btn btn-primary btn-sm">Fill now</Link>}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <Card title="Recent notifications" className="md:col-span-2" action={<Link href="/notifications" className="link text-sm">View all</Link>}>
          {(notes.data ?? []).length === 0 ? (
            <Empty>Nothing new.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {(notes.data ?? []).map((n) => (
                <li key={n.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                  <div>
                    <Link href={n.link ?? '#'} className={n.read_at ? '' : 'font-medium'}>{n.title}</Link>
                    {n.body && <div className="text-muted">{n.body}</div>}
                  </div>
                  <span className="shrink-0 text-xs text-muted">{fmtDateTime(n.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
