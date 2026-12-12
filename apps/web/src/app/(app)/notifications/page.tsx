import Link from 'next/link'
import { getMe } from '@/lib/auth'
import { Card, Empty, PageHeader } from '@/components/ui'
import { Submit } from '@/components/submit'
import { fmtDateTime } from '@/lib/format'
import { markAllRead } from '../actions'

export default async function NotificationsPage() {
  const { supabase, profile } = await getMe()
  const { data } = await supabase.from('notifications').select('*').eq('user_id', profile.id).order('created_at', { ascending: false }).limit(100)

  return (
    <>
      <PageHeader title="Notifications" action={<form action={markAllRead}><Submit variant="ghost">Mark all read</Submit></form>} />
      <Card>
        {(data ?? []).length === 0 ? <Empty>No notifications.</Empty> : (
          <ul className="divide-y divide-line">
            {(data ?? []).map((n) => (
              <li key={n.id} className="flex items-start gap-3 py-3 text-sm">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-accent'}`} />
                <div className="min-w-0 flex-1">
                  <Link href={n.link ?? '#'} className={n.read_at ? '' : 'font-medium'}>{n.title}</Link>
                  {n.body && <div className="text-muted">{n.body}</div>}
                </div>
                <span className="shrink-0 text-xs text-muted">{fmtDateTime(n.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
