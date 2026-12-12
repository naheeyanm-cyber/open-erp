import Link from 'next/link'
import { getMe } from '@/lib/auth'
import { Badge, Card, Empty, Field, Flash, PageHeader, type SP } from '@/components/ui'
import { Submit } from '@/components/submit'
import { todayIn } from '@/lib/format'
import { createForm, toggleForm } from './actions'

export default async function FormsPage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  const { supabase, profile, isHR } = await getMe()
  const { data: settings } = await supabase.from('settings').select('timezone').single()
  const today = todayIn(settings?.timezone ?? 'UTC')

  const { data: forms } = await supabase
    .from('forms')
    .select('*, form_responses(response_date)')
    .eq('form_responses.employee_id', profile.id)
    .order('created_at', { ascending: false })

  return (
    <>
      <PageHeader title="Forms" subtitle="Lunch orders, surveys, equipment requests and anything else HR needs to collect." />
      <Flash params={params} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className={`space-y-3 ${isHR ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
          {(forms ?? []).length === 0 && <Card><Empty>No forms yet.</Empty></Card>}
          {(forms ?? []).map((f) => {
            const done = (f.form_responses ?? []).some((r: { response_date: string }) => !f.daily || r.response_date === today)
            return (
              <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
                <div>
                  <Link href={`/forms/${f.id}`} className="font-medium hover:underline">{f.title}</Link>
                  <div className="text-sm text-muted">
                    {f.description}
                    {f.daily && <> · daily{f.cutoff_time ? `, closes ${String(f.cutoff_time).slice(0, 5)}` : ''}</>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {!f.is_active && <Badge>closed</Badge>}
                  {done ? <Badge tone="approved">submitted</Badge> : f.is_active && <Link href={`/forms/${f.id}`} className="btn btn-primary btn-sm">Fill</Link>}
                  {isHR && (
                    <form action={toggleForm}>
                      <input type="hidden" name="id" value={f.id} />
                      <input type="hidden" name="active" value={String(!f.is_active)} />
                      <button className="btn btn-ghost btn-sm">{f.is_active ? 'Close' : 'Reopen'}</button>
                    </form>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {isHR && (
          <Card title="New form">
            <form action={createForm} className="space-y-3">
              <Field label="Title"><input name="title" required className="input" placeholder="Friday team lunch" /></Field>
              <Field label="Description"><input name="description" className="input" /></Field>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="daily" /> Repeats daily</label>
                <input type="time" name="cutoff_time" className="input w-auto" title="Daily cut-off" />
              </div>
              <Field label="Fields" hint="One per line: Label | type | options | required. Types: text, textarea, number, select, checkbox, date.">
                <textarea
                  name="fields"
                  rows={5}
                  required
                  className="input font-mono text-xs"
                  defaultValue={'Meal | select | Chicken, Beef, Vegetarian | required\nDrink | select | Water, Juice, Soda\nAllergies | text'}
                />
              </Field>
              <Submit>Publish form</Submit>
            </form>
          </Card>
        )}
      </div>
    </>
  )
}
