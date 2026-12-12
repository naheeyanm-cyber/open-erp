'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

/** Unread-count bell that updates live via Supabase Realtime. */
export function Bell({ userId, initialUnread }: { userId: string; initialUnread: number }) {
  const [unread, setUnread] = useState(initialUnread)
  const router = useRouter()

  useEffect(() => setUnread(initialUnread), [initialUnread])

  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, (payload) => {
        setUnread((n) => n + 1)
        const n = payload.new as { title: string; body: string | null }
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(n.title, { body: n.body ?? undefined })
        }
        router.refresh()
      })
      .subscribe()
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [userId, router])

  return (
    <Link href="/notifications" className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface hover:bg-bg" aria-label="Notifications">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
      {unread > 0 && (
        <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-rose-600 px-1 text-center text-[10px] font-semibold leading-4 text-white">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  )
}
