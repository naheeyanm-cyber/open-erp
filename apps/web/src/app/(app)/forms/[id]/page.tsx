import { notFound } from 'next/navigation'
import { getMe } from '@/lib/auth'
import { Card, Empty, Field, Flash, PageHeader, Table, Td } from '@/components/ui'
import { Submit } from '@/components/submit'
import { todayIn } from '@/lib/format'
import type { FormField } from '@/lib/types'
import { submitResponse } from '../actions'

export default async function FormPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params
  const sp = await searchParams
  const { supabase, profile, isHR } = await getMe()
  const { data: settings } = await supabase.from('settings').select('timezone').single()
  const today = todayIn(settings?.timezone ?? 'UTC')

  const { data: form } = await supabase.from('forms').select('*').eq('id', Number(id)).maybeSingle()
  if (!form) notFound()
  const fields = form.fields as FormField[]
  const responseDate = form.daily ? today : '2000-01-01'
  const day = sp.date ?? today

  const [{ data: mine }, { data: responses }] = await Promise.all([
    supabase.from('form_responses').select('answers').eq('form_id', form.id).eq('employee_id', profile.id).eq('response_date', responseDate).maybeSingle(),
    isHR
      ? supabase
          .from('form_responses')
          .select('answers, updated_at, employee:profiles!form_responses_employee_id_fkey(full_name)')
          .eq('form_id', form.id)
          .eq('response_date', form.daily ? day : '2000-01-01')
          .order('updated_at')
      : Promise.resolve({ data: [] }),
  ])
  const prev = (mine?.answers ?? {}) as Record<string, string | boolean>

  // Tally select fields (e.g. how many of each meal to order)
  const tallies = fields
    .filter((f) => f.type === 'select')
    .map((f) => {
      const counts = new Map<string, number>()
      for (const r of responses ?? []) {
        const v = String((r.answers as Record<string, unknown>)[f.name] ?? '')
        if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
      }
      return { field: f, counts: [...counts.entries()].sort((a, b) => b[1] - a[1]) }
    })

  return (
    <>
      <PageHeader title={form.title} subtitle={form.description ?? undefined} />
      <Flash params={sp} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={mine ? 'Your response (you can still change it)' : 'Your response'}>
          {!form.is_active ? <Empty>This form is closed.</Empty> : (
            <form action={submitResponse} className="space-y-3">
              <input type="hidden" name="form_id" value={form.id} />
              {fields.map((f) => (
                <Field key={f.name} label={`${f.label}${f.required ? ' *' : ''}`}>
                  {f.type === 'select' ? (
                    <select name={f.name} required={f.required} defaultValue={String(prev[f.name] ?? '')} className="input">
                      <option value="">Choose…</option>
                      {f.options?.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  ) : f.type === 'textarea' ? (
                    <textarea name={f.name} required={f.required} defaultValue={String(prev[f.name] ?? '')} rows={3} className="input" />
                  ) : f.type === 'checkbox' ? (
                    <input type="checkbox" name={f.name} defaultChecked={prev[f.name] === true} />
                  ) : (
                    <input type={f.type} name={f.name} required={f.required} defaultValue={String(prev[f.name] ?? '')} className="input" />
                  )}
                </Field>
              ))}
              {form.daily && form.cutoff_time && <p className="text-xs text-muted">Closes daily at {String(form.cutoff_time).slice(0, 5)}.</p>}
              <Submit>{mine ? 'Update' : 'Submit'}</Submit>
            </form>
          )}
        </Card>

        {isHR && (
          <div className="space-y-4 lg:col-span-2">
            {form.daily && (
              <form className="flex gap-2">
                <input type="date" name="date" defaultValue={day} className="input w-auto" />
                <button className="btn btn-ghost">Show</button>
              </form>
            )}
            {tallies.map((t) => (
              <Card key={t.field.name} title={`${t.field.label} — totals (${responses?.length ?? 0} responses)`}>
                {t.counts.length === 0 ? <Empty>No responses yet.</Empty> : (
                  <div className="flex flex-wrap gap-2">
                    {t.counts.map(([k, n]) => (
                      <span key={k} className="rounded-lg bg-bg px-3 py-2 text-sm"><strong className="tabular-nums">{n}</strong> × {k}</span>
                    ))}
                  </div>
                )}
              </Card>
            ))}
            <Card title="Responses">
              {(responses ?? []).length === 0 ? <Empty>No responses.</Empty> : (
                <Table head={['Employee', ...fields.map((f) => f.label)]}>
                  {(responses ?? []).map((r, i) => {
                    const a = r.answers as Record<string, unknown>
                    const emp = r.employee as unknown as { full_name: string } | null
                    return (
                      <tr key={i}>
                        <Td>{emp?.full_name}</Td>
                        {fields.map((f) => <Td key={f.name}>{typeof a[f.name] === 'boolean' ? (a[f.name] ? '✓' : '') : String(a[f.name] ?? '')}</Td>)}
                      </tr>
                    )
                  })}
                </Table>
              )}
            </Card>
          </div>
        )}
      </div>
    </>
  )
}
