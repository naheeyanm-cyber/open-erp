'use server'
import { revalidatePath } from 'next/cache'
import { getMe } from '@/lib/auth'
import { finish, str } from '@/lib/actions'

/** Called by <Uploader> after the file is in Storage. Returns { error } instead of redirecting. */
export async function saveDocument(fd: FormData) {
  const { supabase, profile, isHR } = await getMe()
  const ownerField = str(fd, 'owner_id')
  const owner = isHR ? ownerField : profile.id // HR may file for anyone, or company-wide (null)
  const path = str(fd, 'storage_path')
  if (!path) return { error: 'Choose a file' }

  const { error } = await supabase.from('documents').insert({
    owner_id: owner,
    uploaded_by: profile.id,
    category: str(fd, 'category') ?? 'other',
    title: str(fd, 'title') ?? str(fd, 'file_name') ?? 'Untitled',
    storage_path: path,
    mime_type: str(fd, 'mime_type'),
    size_bytes: Number(fd.get('size_bytes')) || null,
    visibility: owner ? 'private' : 'company',
    request_id: Number(fd.get('request_id')) || null,
  })
  if (error) {
    await supabase.storage.from('documents').remove([path])
    return { error: error.message }
  }
  revalidatePath('/documents')
  revalidatePath('/requests')
  return {}
}

export async function deleteDocument(fd: FormData) {
  const { supabase } = await getMe()
  const id = Number(fd.get('id'))
  const { data: doc } = await supabase.from('documents').select('storage_path').eq('id', id).single()
  const { error } = await supabase.from('documents').delete().eq('id', id)
  if (!error && doc) await supabase.storage.from('documents').remove([doc.storage_path])
  finish('/documents', error, 'Document deleted.')
}
