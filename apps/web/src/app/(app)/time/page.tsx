import { getMe } from '@/lib/auth'
import { Badge, Card, Empty, PageHeader, Stat, Table, Td, type SP } from '@/components/ui'
import { dayBounds, fmtDate, fmtDuration, fmtTime, todayIn } from '@/lib/format'

type Sample = { app_name: string | null; domain: string | null; duration_seconds: number; is_idle: boolean }

function top(samples: Sample[], key: 'app_name' | 'domain', n = 8) {
  const totals = new Map<string, number>()
  for (const s of samples) {
    const k = s[key]
    if (!k || s.is_idle) continue
    totals.set(k, (totals.get(k) ?? 0) + s.duration_seconds)
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, n)
}

function Bars({ rows }: { rows: [string, number][] }) {
  if (!rows.length) return <Empty>No activity recorded.</Empty>
  const max = rows[0][1]
  return (
    <ul className="space-y-2">
      {rows.map(([k, v]) => (
        <li key={k} className="text-sm">
          <div className="mb-0.5 flex justify-between gap-2">
            <span className="truncate">{k}</span>
            <span className="shrink-0 tabular-nums text-muted">{fmtDuration(v)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-bg">
            <div className="h-1.5 rounded-full bg-accent" style={{ width: `${(v / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

export default async function TimePage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase, profile, isApprover, isHR } = await getMe()
  const { data: settings } = await supabase.from('settings').select('timezone').single()
  const tz = settings?.timezone ?? 'UTC'
  const date = params.date ?? todayIn(tz)
  const employeeId = isApprover && params.employee ? params.employee : profile.id
  const [from, to] = dayBounds(date, tz)

  // People this user may view (HR: everyone; managers: self + direct reports). RLS enforces it on the data itself.
  let peopleQuery = supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name')
  if (!isHR) peopleQuery = peopleQuery.or(`id.eq.${profile.id},manager_id.eq.${profile.id}`)
  const { data: people } = isApprover ? await peopleQuery : { data: [] as { id: string; full_name: string }[] }

  const [att, sessions, samples, shots, team] = await Promise.all([
    supabase.from('attendance').select('*').eq('employee_id', employeeId).order('work_date', { ascending: false }).limit(14),
    supabase.from('work_sessions').select('*').eq('employee_id', employeeId).gte('started_at', from).lt('started_at', to).order('started_at'),
    supabase.from('activity_samples').select('app_name, domain, duration_seconds, is_idle').eq('employee_id', employeeId).gte('started_at', from).lt('started_at', to).limit(5000),
    supabase.from('screenshots').select('*').eq('employee_id', employeeId).gte('captured_at', from).lt('captured_at', to).order('captured_at'),
    isApprover ? supabase.from('attendance').select('employee_id, check_in, check_out, late_minutes').eq('work_date', date) : Promise.resolve({ data: [] }),
  ])

  const active = (sessions.data ?? []).reduce((s, r) => s + r.active_seconds, 0)
  const idle = (sessions.data ?? []).reduce((s, r) => s + r.idle_seconds, 0)
  const paths = (shots.data ?? []).map((s) => s.storage_path)
  const { data: signed } = paths.length ? await supabase.storage.from('screenshots').createSignedUrls(paths, 3600) : { data: [] }
  const urlFor = new Map((signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])))
  const teamById = new Map((team.data ?? []).map((t) => [t.employee_id, t]))
  const viewing = people?.find((p) => p.id === employeeId)?.full_name ?? profile.full_name

  return (
    <>
      <PageHeader title="Time & activity" subtitle={`${viewing} · ${fmtDate(date)}`} />

      <form className="mb-6 flex flex-wrap items-end gap-3">
        {isApprover && (
          <select name="employee" defaultValue={employeeId} className="input w-auto">
            {people?.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        )}
        <input type="date" name="date" defaultValue={date} className="input w-auto" />
        <button className="btn btn-ghost">Show</button>
      </form>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat label="Active" value={fmtDuration(active)} />
        <Stat label="Idle" value={fmtDuration(idle)} />
        <Stat label="Productivity" value={active + idle ? `${Math.round((active / (active + idle)) * 100)}%` : '—'} />
        <Stat label="Screenshots" value={paths.length} />
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card title="Top applications"><Bars rows={top(samples.data ?? [], 'app_name')} /></Card>
        <Card title="Top websites"><Bars rows={top(samples.data ?? [], 'domain')} /></Card>
      </div>

      <Card title="Screenshots" className="mt-4">
        {paths.length === 0 ? (
          <Empty>No screenshots for this day. Screenshots are captured by the desktop agent.</Empty>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {(shots.data ?? []).map((s) => (
              <a key={s.id} href={urlFor.get(s.storage_path)} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-lg border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFor.get(s.storage_path)} alt={`Screenshot at ${fmtTime(s.captured_at)}`} className="aspect-video w-full object-cover transition group-hover:opacity-90" loading="lazy" />
                <div className="flex justify-between px-2 py-1 text-xs text-muted">
                  <span>{fmtTime(s.captured_at)}</span>
                  {s.activity_percent != null && <span>{s.activity_percent}% active</span>}
                </div>
              </a>
            ))}
          </div>
        )}
      </Card>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card title="Sessions">
          {(sessions.data ?? []).length === 0 ? <Empty>No tracked sessions.</Empty> : (
            <Table head={['Start', 'End', 'Active', 'Device']}>
              {(sessions.data ?? []).map((s) => (
                <tr key={s.id}>
                  <Td>{fmtTime(s.started_at)}</Td>
                  <Td>{s.ended_at ? fmtTime(s.ended_at) : <Badge tone="approved">live</Badge>}</Td>
                  <Td>{fmtDuration(s.active_seconds)}</Td>
                  <Td className="text-muted">{s.device_name} · {s.os}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="Attendance (last 14 days)">
          {(att.data ?? []).length === 0 ? <Empty>No attendance yet.</Empty> : (
            <Table head={['Date', 'In', 'Out', '']}>
              {(att.data ?? []).map((a) => (
                <tr key={a.id}>
                  <Td>{fmtDate(a.work_date)}</Td>
                  <Td>{fmtTime(a.check_in)}</Td>
                  <Td>{fmtTime(a.check_out)}</Td>
                  <Td>{a.late_minutes > 0 && <Badge tone="late">{a.late_minutes}m late</Badge>}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      {isApprover && (
        <Card title={`Team attendance · ${fmtDate(date)}`} className="mt-4">
          <Table head={['Employee', 'Checked in', 'Checked out', 'Status']}>
            {people?.map((p) => {
              const t = teamById.get(p.id)
              return (
                <tr key={p.id}>
                  <Td><a className="link" href={`/time?employee=${p.id}&date=${date}`}>{p.full_name}</a></Td>
                  <Td>{fmtTime(t?.check_in)}</Td>
                  <Td>{fmtTime(t?.check_out)}</Td>
                  <Td>{!t ? <Badge>absent</Badge> : t.late_minutes > 0 ? <Badge tone="late">{t.late_minutes}m late</Badge> : <Badge tone="present">on time</Badge>}</Td>
                </tr>
              )
            })}
          </Table>
        </Card>
      )}
    </>
  )
}
