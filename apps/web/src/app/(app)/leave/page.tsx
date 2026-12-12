import { getMe } from '@/lib/auth'
import { Badge, Card, Empty, Field, Flash, PageHeader, Table, Td, type SP } from '@/components/ui'
import { Submit } from '@/components/submit'
import { fmtDate, todayIn } from '@/lib/format'
import { cancelLeave, decideLeave, requestLeave } from './actions'

const SELECT = '*, leave_types(name), employee:profiles!leave_requests_employee_id_fkey(full_name)'

export default async function LeavePage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase, profile, isApprover } = await getMe()
  const { data: settings } = await supabase.from('settings').select('timezone').single()
  const today = todayIn(settings?.timezone ?? 'UTC')

  const [types, balances, mine, pending, away] = await Promise.all([
    supabase.from('leave_types').select('*').eq('is_active', true).order('id'),
    supabase.from('leave_balances').select('*').eq('employee_id', profile.id),
    supabase.from('leave_requests').select(SELECT).eq('employee_id', profile.id).order('start_date', { ascending: false }).limit(30),
    isApprover
      ? supabase.from('leave_requests').select(SELECT).eq('status', 'pending').neq('employee_id', profile.id).order('start_date')
      : Promise.resolve({ data: [] }),
    supabase.rpc('who_is_out', { d: today }),
  ])

  return (
    <>
      <PageHeader title="Leave" subtitle="Balances reset every calendar year." />
      <Flash params={params} />

      <div className="mb-4 grid grid-cols-2 gap-4 md:grid-cols-4">
        {(balances.data ?? []).map((b) => (
          <div key={b.leave_type_id} className="rounded-xl border border-line bg-surface p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-muted">{b.leave_type}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{Number(b.allocated) - Number(b.used)}</div>
            <div className="text-xs text-muted">of {Number(b.allocated)} · {Number(b.used)} used{Number(b.pending) ? ` · ${Number(b.pending)} pending` : ''}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Request leave">
          <form action={requestLeave} className="space-y-3">
            <Field label="Type">
              <select name="leave_type_id" className="input" required>
                {(types.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}{t.requires_document ? ' (document required)' : ''}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From"><input type="date" name="start_date" required className="input" min={today} /></Field>
              <Field label="To"><input type="date" name="end_date" className="input" min={today} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="half_day" /> Half day</label>
            <Field label="Reason"><textarea name="reason" rows={3} className="input" /></Field>
            <Submit>Submit request</Submit>
          </form>
        </Card>

        <div className="space-y-4 lg:col-span-2">
          {isApprover && (
            <Card title={`Awaiting your approval (${pending.data?.length ?? 0})`}>
              {(pending.data ?? []).length === 0 ? <Empty>Nothing to approve.</Empty> : (
                <ul className="divide-y divide-line">
                  {(pending.data ?? []).map((r) => (
                    <li key={r.id} className="py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                        <span><strong>{r.employee?.full_name}</strong> · {r.leave_types?.name} · {Number(r.days)} day(s)</span>
                        <span className="text-muted">{fmtDate(r.start_date)} → {fmtDate(r.end_date)}</span>
                      </div>
                      {r.reason && <p className="mt-1 text-sm text-muted">“{r.reason}”</p>}
                      <form action={decideLeave} className="mt-2 flex flex-wrap gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <input name="note" placeholder="Note (optional)" className="input max-w-xs flex-1" />
                        <button name="decision" value="approve" className="btn btn-primary">Approve</button>
                        <button name="decision" value="reject" className="btn btn-ghost">Reject</button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          <Card title="Who's off today">
            {(away.data ?? []).length === 0 ? <Empty>Everyone&apos;s in.</Empty> : (
              <div className="flex flex-wrap gap-2">
                {(away.data ?? []).map((r: { employee_id: string; full_name: string; leave_type: string; end_date: string }) => (
                  <span key={r.employee_id} className="rounded-full bg-bg px-3 py-1 text-sm">{r.full_name} · {r.leave_type} until {fmtDate(r.end_date)}</span>
                ))}
              </div>
            )}
          </Card>

          <Card title="My requests">
            {(mine.data ?? []).length === 0 ? <Empty>No leave requests yet.</Empty> : (
              <Table head={['Type', 'Dates', 'Days', 'Status', '']}>
                {(mine.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <Td>{r.leave_types?.name}</Td>
                    <Td>{fmtDate(r.start_date)} → {fmtDate(r.end_date)}</Td>
                    <Td>{Number(r.days)}</Td>
                    <Td><Badge>{r.status}</Badge>{r.decision_note && <div className="mt-0.5 text-xs text-muted">{r.decision_note}</div>}</Td>
                    <Td>
                      {r.status === 'pending' && (
                        <form action={cancelLeave}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className="text-xs text-muted hover:text-rose-600">Cancel</button>
                        </form>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
