'use client'
import { useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

type Meta = { storage_path: string; mime_type: string; size_bytes: number; file_name: string }

/**
 * Uploads straight from the browser to Supabase Storage (avoids serverless body-size limits),
 * then calls a server action with the remaining form fields plus the storage metadata.
 * The action should return `{ error }` rather than redirect.
 * `folder` must start with the owner's user id (or "company") to satisfy storage RLS.
 */
export function Uploader({
  bucket = 'documents',
  folder,
  folderFrom,
  onUploaded,
  children,
  submitLabel = 'Upload',
  required = true,
}: {
  bucket?: string
  folder: string
  /** Name of a form field whose value (an employee id, or empty for "company") picks the folder. */
  folderFrom?: string
  onUploaded: (fd: FormData) => Promise<{ error?: string } | void>
  children?: ReactNode
  submitLabel?: string
  required?: boolean
}) {
  const ref = useRef<HTMLFormElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  async function handle(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const fd = new FormData(e.currentTarget)
    const file = fd.get('file') as File | null
    fd.delete('file')
    setBusy(true)
    try {
      if (file && file.size > 0) {
        const supabase = createClient()
        const safe = file.name.replace(/[^\w.\-]+/g, '_')
        const dir = folderFrom ? String(fd.get(folderFrom) || 'company') : folder
        const path = `${dir}/${Date.now()}-${safe}`
        const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type })
        if (error) throw error
        const meta: Meta = { storage_path: path, mime_type: file.type, size_bytes: file.size, file_name: file.name }
        Object.entries(meta).forEach(([k, v]) => fd.set(k, String(v)))
      }
      const res = await onUploaded(fd)
      if (res?.error) throw new Error(res.error)
      ref.current?.reset()
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form ref={ref} onSubmit={handle} className="space-y-3">
      {children}
      <input name="file" type="file" required={required} className="input file:mr-3 file:rounded-md file:border-0 file:bg-accent/10 file:px-2 file:py-1 file:text-accent" />
      {error && <p className="text-sm text-rose-600">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Uploading…' : submitLabel}</button>
    </form>
  )
}
