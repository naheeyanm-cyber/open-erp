import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

/** Finish a server action: revalidate and bounce back with a flash message. */
export function finish(path: string, error?: { message: string } | null, ok?: string): never {
  const [base, query] = path.split('?')
  revalidatePath(base)
  const params = new URLSearchParams(query)
  if (error) params.set('error', error.message)
  else if (ok) params.set('ok', ok)
  const qs = params.toString()
  redirect(qs ? `${base}?${qs}` : base)
}

export const str = (fd: FormData, key: string) => {
  const v = fd.get(key)
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
}
