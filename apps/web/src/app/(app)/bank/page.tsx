import { getMe } from '@/lib/auth'
import { Badge, Card, Empty, Field, Flash, PageHeader, Table, Td, type SP } from '@/components/ui'
import { Submit } from '@/components/submit'
import { fmtDate, maskAccount } from '@/lib/format'
import { deleteBank, saveBank, verifyBank } from './actions'

type Account = {
  id: number; employee_id: string; bank_name: string; account_holder: string; account_number: string
  iban: string | null; swift_code: string | null; branch: string | null; is_primary: boolean
  verified_at: string | null; updated_at: string; employee?: { full_name: string } | null
}

export default async function BankPage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase, profile, isHR } = await getMe()
  const [{ data: mine }, { data: all }] = await Promise.all([
    supabase.from('bank_accounts').select('*').eq('employee_id', profile.id).order('is_primary', { ascending: false }),
    isHR
      ? supabase.from('bank_accounts').select('*, employee:profiles!bank_accounts_employee_id_fkey(full_name)').eq('is_primary', true).order('updated_at', { ascending: false })
      : Promise.resolve({ data: [] }),
  ])
  const primary = (mine as Account[] | null)?.[0]

  return (
    <>
      <PageHeader
        title="Bank details"
        subtitle="Where your salary is paid. Visible only to you and HR."
        action={isHR ? <a href="/api/bank-export" className="btn btn-ghost">Export payroll CSV</a> : undefined}
      />
      <Flash params={params} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={primary ? 'Update salary account' : 'Add salary account'}>
          <form action={saveBank} className="space-y-3">
            {primary && <input type="hidden" name="id" value={primary.id} />}
            <Field label="Bank name"><input name="bank_name" required defaultValue={primary?.bank_name} className="input" /></Field>
            <Field label="Account holder"><input name="account_holder" required defaultValue={primary?.account_holder ?? profile.full_name} className="input" /></Field>
            <Field label="Account number"><input name="account_number" required defaultValue={primary?.account_number} className="input" autoComplete="off" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="IBAN"><input name="iban" defaultValue={primary?.iban ?? ''} className="input" autoComplete="off" /></Field>
              <Field label="SWIFT / BIC"><input name="swift_code" defaultValue={primary?.swift_code ?? ''} className="input" /></Field>
            </div>
            <Field label="Branch"><input name="branch" defaultValue={primary?.branch ?? ''} className="input" /></Field>
            <Submit>Save</Submit>
          </form>
        </Card>

        <div className="space-y-4 lg:col-span-2">
          <Card title="My accounts">
            {(mine ?? []).length === 0 ? <Empty>No bank account on file. Add one so payroll can pay you.</Empty> : (
              <ul className="divide-y divide-line">
                {(mine as Account[]).map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div>
                      <div className="font-medium">{a.bank_name} · {maskAccount(a.account_number)}</div>
                      <div className="text-xs text-muted">{a.account_holder}{a.iban ? ` · IBAN ${maskAccount(a.iban)}` : ''} · updated {fmtDate(a.updated_at)}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      {a.is_primary && <Badge tone="company">primary</Badge>}
                      {a.verified_at ? <Badge tone="verified">verified</Badge> : <Badge tone="unverified">awaiting HR</Badge>}
                      <form action={deleteBank}>
                        <input type="hidden" name="id" value={a.id} />
                        <button className="text-xs text-muted hover:text-rose-600">Remove</button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {isHR && (
            <Card title="All salary accounts (HR)">
              {(all ?? []).length === 0 ? <Empty>No accounts yet.</Empty> : (
                <Table head={['Employee', 'Bank', 'Account', 'IBAN / SWIFT', 'Status']}>
                  {(all as Account[]).map((a) => (
                    <tr key={a.id}>
                      <Td>{a.employee?.full_name}</Td>
                      <Td>{a.bank_name}{a.branch ? <div className="text-xs text-muted">{a.branch}</div> : null}</Td>
                      <Td className="font-mono text-xs">{a.account_number}<div className="text-muted">{a.account_holder}</div></Td>
                      <Td className="font-mono text-xs">{a.iban ?? '—'}<div className="text-muted">{a.swift_code}</div></Td>
                      <Td>
                        {a.verified_at ? <Badge tone="verified">verified</Badge> : (
                          <form action={verifyBank}><input type="hidden" name="id" value={a.id} /><button className="btn btn-primary btn-sm">Verify</button></form>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
