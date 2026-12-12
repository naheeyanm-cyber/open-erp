import { getMe } from '@/lib/auth'
import { Badge, Card, Empty, Field, Flash, PageHeader, Table, Td, type SP } from '@/components/ui'
import { Uploader } from '@/components/uploader'
import { DOC_CATEGORIES, categoryLabel } from '@/lib/types'
import { fmtBytes, fmtDate } from '@/lib/format'
import { deleteDocument, saveDocument } from './actions'

export default async function DocumentsPage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase, profile, isHR } = await getMe()

  let q = supabase
    .from('documents')
    .select('*, owner:profiles!documents_owner_id_fkey(full_name), uploader:profiles!documents_uploaded_by_fkey(full_name)')
    .order('created_at', { ascending: false })
    .limit(200)
  if (params.category) q = q.eq('category', params.category)
  if (params.employee === 'company') q = q.is('owner_id', null)
  else if (params.employee) q = q.eq('owner_id', params.employee)
  else if (!isHR) q = q.or(`owner_id.eq.${profile.id},owner_id.is.null`)

  const [{ data: docs }, { data: people }] = await Promise.all([
    q,
    isHR ? supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name') : Promise.resolve({ data: [] }),
  ])

  const paths = (docs ?? []).map((d) => d.storage_path)
  const { data: signed } = paths.length ? await supabase.storage.from('documents').createSignedUrls(paths, 600, { download: true }) : { data: [] }
  const urlFor = new Map((signed ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])))

  return (
    <>
      <PageHeader title="Documents" subtitle="Tax returns, certificates, release letters, payslips and company policies — stored privately." />
      <Flash params={params} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Upload">
          <Uploader folder={profile.id} folderFrom={isHR ? 'owner_id' : undefined} onUploaded={saveDocument}>
            {isHR && (
              <Field label="Belongs to" hint="Company-wide documents are visible to everyone.">
                <select name="owner_id" className="input" defaultValue={profile.id}>
                  <option value="">Company-wide</option>
                  {(people ?? []).map((p: { id: string; full_name: string }) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Category">
              <select name="category" className="input">
                {DOC_CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Title"><input name="title" className="input" placeholder="e.g. 2025 tax return" /></Field>
          </Uploader>
          <p className="mt-3 text-xs text-muted">Only you and HR can see your personal documents. Managers cannot.</p>
        </Card>

        <Card title="Files" className="lg:col-span-2">
          <form className="mb-4 flex flex-wrap gap-2">
            {isHR && (
              <select name="employee" defaultValue={params.employee ?? ''} className="input w-auto">
                <option value="">Everyone</option>
                <option value="company">Company-wide</option>
                {(people ?? []).map((p: { id: string; full_name: string }) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            )}
            <select name="category" defaultValue={params.category ?? ''} className="input w-auto">
              <option value="">All categories</option>
              {DOC_CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="btn btn-ghost">Filter</button>
          </form>

          {(docs ?? []).length === 0 ? <Empty>No documents yet.</Empty> : (
            <Table head={['Title', 'Category', 'Owner', 'Added', '']}>
              {(docs ?? []).map((d) => (
                <tr key={d.id}>
                  <Td>
                    <a href={urlFor.get(d.storage_path)} className="link font-medium">{d.title}</a>
                    <div className="text-xs text-muted">{fmtBytes(d.size_bytes)}{d.uploader?.full_name ? ` · by ${d.uploader.full_name}` : ''}</div>
                  </Td>
                  <Td>{categoryLabel(d.category)}</Td>
                  <Td>{d.owner?.full_name ?? <Badge tone="company">company</Badge>}</Td>
                  <Td className="text-muted">{fmtDate(d.created_at)}</Td>
                  <Td>
                    {(d.uploaded_by === profile.id || isHR) && (
                      <form action={deleteDocument}>
                        <input type="hidden" name="id" value={d.id} />
                        <button className="text-xs text-muted hover:text-rose-600">Delete</button>
                      </form>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
    </>
  )
}
