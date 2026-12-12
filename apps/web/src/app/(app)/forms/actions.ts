'use server'
import { getMe, requireHR } from '@/lib/auth'
import { finish, str } from '@/lib/actions'
import type { FormField } from '@/lib/types'

const TYPES = ['text', 'textarea', 'number', 'select', 'checkbox', 'date'] as const

/**
 * Field definition syntax, one per line:
 *   Label | type | option A, option B | required
 * e.g. "Meal | select | Chicken, Veg | required"
 */
function parseFields(src: string): FormField[] {
  return src
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, i) => {
      const [label, rawType = 'text', opts = '', req = ''] = line.split('|').map((s) => s.trim())
      const type = (TYPES as readonly string[]).includes(rawType) ? (rawType as FormField['type']) : 'text'
      const name = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `field_${i}`
      return {
        name,
        label,
        type,
        options: type === 'select' ? opts.split(',').map((o) => o.trim()).filter(Boolean) : undefined,
        required: /required/i.test(req) || /required/i.test(opts),
      }
    })
}

export async function createForm(fd: FormData) {
  const { supabase, profile } = await requireHR()
  const fields = parseFields(String(fd.get('fields') ?? ''))
  if (!fields.length) finish('/forms', { message: 'Add at least one field' })
  const { error } = await supabase.from('forms').insert({
    title: str(fd, 'title'),
    description: str(fd, 'description'),
    daily: fd.get('daily') === 'on',
    cutoff_time: str(fd, 'cutoff_time'),
    fields,
    created_by: profile.id,
  })
  finish('/forms', error, 'Form published.')
}

export async function toggleForm(fd: FormData) {
  const { supabase } = await requireHR()
  const { error } = await supabase.from('forms').update({ is_active: fd.get('active') === 'true' }).eq('id', Number(fd.get('id')))
  finish('/forms', error)
}

export async function submitResponse(fd: FormData) {
  const { supabase, profile } = await getMe()
  const formId = Number(fd.get('form_id'))
  const { data: form } = await supabase.from('forms').select('fields').eq('id', formId).single()
  const answers: Record<string, string | boolean> = {}
  for (const f of (form?.fields ?? []) as FormField[]) {
    answers[f.name] = f.type === 'checkbox' ? fd.get(f.name) === 'on' : String(fd.get(f.name) ?? '')
    if (f.required && f.type !== 'checkbox' && !answers[f.name]) finish(`/forms/${formId}`, { message: `${f.label} is required` })
  }
  const { error } = await supabase
    .from('form_responses')
    .upsert({ form_id: formId, employee_id: profile.id, answers }, { onConflict: 'form_id,employee_id,response_date' })
  finish(`/forms/${formId}`, error, 'Response saved.')
}
