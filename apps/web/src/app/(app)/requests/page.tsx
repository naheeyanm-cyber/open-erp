import { getMe } from '@/lib/auth'
import { Badge, Card, Empty, Field, Flash, PageHeader, type SP } from '@/components/ui'
import { Submit } from '@/components/submit'
import { Uploader } from '@/components/uploader'
import { DOC_CATEGORIES, categoryLabel } from '@/lib/types'
import { fmtDate } from '@/lib/format'
import { saveDocument } from '../documents/actions'
import { closeRequest, createRequest } from './actions'

type Req = {
  id: number; direction: 'employee_to_hr' | 'hr_to_employee'; employee_id: string; requested_by: string
  category: string; title: string; details: string | null; due_date: string | null; status: string
  response_note: string | null; created_at: string
  employee: { full_name: string } | null
  document: { title: string; storage_path: string } | null
}

export default async function RequestsPage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase, profile, isHR } = await getMe()

  let q = supabase
    .from('document_requests')
    .select('*, employee:profiles!document_requests_employee_id_fkey(full_name), document:documents!document_requests_fulfilled_document_id_fkey(title, storage_path)')
    .order('created_at', { ascending: false })
    .limit(200)
  if (!isHR) q = q.eq('employee_id', profile.id)
  const [{ data }, { data: people }] = await Promise.all([
    q,
    isHR ? supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name') : Promise.resolve({ data: [] }),
  ])
  const reqs = (data ?? []) as Req[]

  const paths = reqs.flatMap((r) => (r.document ? [r.document.storage_path] : []))
  const { data: signed } = paths.length ? await supabase.storage.from('documents').createSignedUrls(paths, 600, { download: true }) : { data: [] }
  const urlFor = new Map((signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])))

  // Requests the current user must act on by uploading
  const mustUpload = (r: Req) =>
    r.status === 'open' && ((r.direction === 'hr_to_employee' && r.employee_id === profile.id) || (r.direction === 'employee_to_hr' && isHR && r.employee_id !== profile.id))
  const todo = reqs.filter(mustUpload)
  const rest = reqs.filter((r) => !mustUpload(r))

  return (
    <>
      <PageHeader title="Document requests" subtitle="Ask HR for a letter or certificate — or respond when HR needs a document from you." />
      <Flash params={params} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={isHR ? 'New request' : 'Request a document from HR'}>
          <form action={createRequest} className="space-y-3">
            {isHR && (
              <>
                <Field label="Direction">
                  <select name="direction" className="input">
                    <option value="hr_to_employee">Ask an employee to upload</option>
                    <option value="employee_to_hr">I need a document from HR</option>
                  </select>
                </Field>
                <Field label="Employee">
                  <select name="employee_id" className="input">
                    {(people ?? []).map((p: { id: string; full_name: string }) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                  </select>
                </Field>
              </>
            )}
            <Field label="Type">
              <select name="category" className="input">
                {DOC_CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="What do you need?"><input name="title" required className="input" placeholder="e.g. Salary certificate for visa" /></Field>
            <Field label="Details"><textarea name="details" rows={3} className="input" /></Field>
            <Field label="Needed by"><input name="due_date" type="date" className="input" /></Field>
            <Submit>Send request</Submit>
          </form>
        </Card>

        <div className="space-y-4 lg:col-span-2">
          <Card title={`Waiting on you (${todo.length})`}>
            {todo.length === 0 ? <Empty>Nothing to upload.</Empty> : (
              <ul className="divide-y divide-line">
                {todo.map((r) => (
                  <li key={r.id} className="space-y-2 py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span><strong>{r.title}</strong> · {categoryLabel(r.category)}{isHR && r.employee ? ` · for ${r.employee.full_name}` : ''}</span>
                      {r.due_date && <span className="text-muted">due {fmtDate(r.due_date)}</span>}
                    </div>
                    {r.details && <p className="text-sm text-muted">{r.details}</p>}
                    <Uploader folder={r.employee_id} onUploaded={saveDocument} submitLabel="Upload & fulfil">
                      <input type="hidden" name="request_id" value={r.id} />
                      <input type="hidden" name="owner_id" value={r.employee_id} />
                      <input type="hidden" name="category" value={r.category} />
                      <input type="hidden" name="title" value={r.title} />
                    </Uploader>
                    {isHR && r.direction === 'employee_to_hr' && (
                      <form action={closeRequest} className="flex gap-2">
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="status" value="rejected" />
                        <input name="note" placeholder="Reason for rejecting" className="input max-w-xs flex-1" />
                        <button className="btn btn-ghost">Reject</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="All requests">
            {rest.length === 0 ? <Empty>No requests.</Empty> : (
              <ul className="divide-y divide-line">
                {rest.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <div>
                      <div><strong>{r.title}</strong> <span className="text-muted">· {r.direction === 'employee_to_hr' ? 'to HR' : 'from HR'}{isHR && r.employee ? ` · ${r.employee.full_name}` : ''}</span></div>
                      <div className="text-xs text-muted">{fmtDate(r.created_at)}{r.response_note ? ` · ${r.response_note}` : ''}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      {r.document && <a className="link" href={urlFor.get(r.document.storage_path)}>Download</a>}
                      <Badge>{r.status}</Badge>
                      {r.status === 'open' && r.requested_by === profile.id && (
                        <form action={closeRequest}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className="text-xs text-muted hover:text-rose-600">Cancel</button>
                        </form>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  )
}
