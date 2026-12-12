import { getMe } from '@/lib/auth'
import { Badge, Card, Empty, Field, Flash, PageHeader, Table, Td, type SP } from '@/components/ui'
import { Submit } from '@/components/submit'
import { fmtDate, fmtMoney } from '@/lib/format'
import { cancelAdvance, decideAdvance, recordRepayment, requestAdvance } from './actions'

type Advance = {
  id: number; employee_id: string; amount: number; currency: string; installments: number; monthly_deduction: number
  reason: string | null; status: string; decision_note: string | null; disbursed_on: string | null; created_at: string
  repaid: number; outstanding: number
}

export default async function AdvancesPage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase, profile, isHR } = await getMe()

  const [{ data: mine }, { data: all }, { data: people }] = await Promise.all([
    supabase.from('advance_summary').select('*').eq('employee_id', profile.id).order('created_at', { ascending: false }),
    isHR ? supabase.from('advance_summary').select('*').neq('employee_id', profile.id).not('status', 'in', '(cancelled)').order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
    isHR ? supabase.from('profiles').select('id, full_name') : Promise.resolve({ data: [] }),
  ])
  const nameOf = new Map((people ?? []).map((p: { id: string; full_name: string }) => [p.id, p.full_name]))

  return (
    <>
      <PageHeader title="Salary advances" subtitle="Request an advance on salary, repaid through monthly deductions." />
      <Flash params={params} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="New request">
          <form action={requestAdvance} className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2"><Field label="Amount"><input name="amount" type="number" min="1" step="0.01" required className="input" /></Field></div>
              <Field label="Currency"><input name="currency" defaultValue="USD" maxLength={3} className="input uppercase" /></Field>
            </div>
            <Field label="Repay over" hint="Monthly salary deductions">
              <select name="installments" className="input" defaultValue="3">
                {[1, 2, 3, 4, 6, 9, 12].map((n) => <option key={n} value={n}>{n} month{n > 1 ? 's' : ''}</option>)}
              </select>
            </Field>
            <Field label="Reason"><textarea name="reason" rows={3} required className="input" /></Field>
            <Submit>Request advance</Submit>
          </form>
        </Card>

        <div className="space-y-4 lg:col-span-2">
          <Card title="My advances">
            {(mine ?? []).length === 0 ? <Empty>No advances.</Empty> : (
              <Table head={['Requested', 'Amount', 'Monthly', 'Outstanding', 'Status', '']}>
                {(mine as Advance[]).map((a) => (
                  <tr key={a.id}>
                    <Td>{fmtDate(a.created_at)}</Td>
                    <Td>{fmtMoney(a.amount, a.currency)}</Td>
                    <Td>{fmtMoney(a.monthly_deduction, a.currency)} × {a.installments}</Td>
                    <Td>{fmtMoney(a.outstanding, a.currency)}</Td>
                    <Td><Badge>{a.status}</Badge>{a.decision_note && <div className="mt-0.5 text-xs text-muted">{a.decision_note}</div>}</Td>
                    <Td>
                      {a.status === 'pending' && (
                        <form action={cancelAdvance}><input type="hidden" name="id" value={a.id} /><button className="text-xs text-muted hover:text-rose-600">Cancel</button></form>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          {isHR && (
            <Card title="All advances (HR)">
              {(all ?? []).length === 0 ? <Empty>No advances.</Empty> : (
                <ul className="divide-y divide-line">
                  {(all as Advance[]).map((a) => (
                    <li key={a.id} className="py-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span><strong>{nameOf.get(a.employee_id)}</strong> · {fmtMoney(a.amount, a.currency)} over {a.installments} mo · outstanding {fmtMoney(a.outstanding, a.currency)}</span>
                        <Badge>{a.status}</Badge>
                      </div>
                      {a.reason && <p className="mt-1 text-muted">“{a.reason}”</p>}
                      {a.status === 'pending' && (
                        <form action={decideAdvance} className="mt-2 flex flex-wrap gap-2">
                          <input type="hidden" name="id" value={a.id} />
                          <input name="note" placeholder="Note (optional)" className="input max-w-xs flex-1" />
                          <button name="decision" value="approve" className="btn btn-primary">Approve</button>
                          <button name="decision" value="reject" className="btn btn-ghost">Reject</button>
                        </form>
                      )}
                      {a.status === 'approved' && (
                        <form action={decideAdvance} className="mt-2">
                          <input type="hidden" name="id" value={a.id} />
                          <button name="decision" value="disburse" className="btn btn-ghost btn-sm">Mark disbursed</button>
                        </form>
                      )}
                      {a.status === 'disbursed' && (
                        <form action={recordRepayment} className="mt-2 flex flex-wrap gap-2">
                          <input type="hidden" name="advance_id" value={a.id} />
                          <input name="amount" type="number" step="0.01" min="0.01" defaultValue={Math.min(a.monthly_deduction, a.outstanding)} className="input w-32" />
                          <input name="paid_on" type="date" className="input w-auto" />
                          <button className="btn btn-ghost btn-sm">Record repayment</button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
