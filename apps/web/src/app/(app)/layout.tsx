import { getMe } from '@/lib/auth'
import { Nav } from '@/components/nav'
import { Bell } from '@/components/bell'
import { signOut } from '@/app/login/actions'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase, profile, isHR } = await getMe()
  const { count } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', profile.id)
    .is('read_at', null)

  return (
    <div className="lg:flex">
      <Nav isHR={isHR} name={profile.full_name} email={profile.email} signOut={signOut} />
      <div className="min-w-0 flex-1">
        <div className="flex justify-end px-4 pt-4 lg:px-8">
          <Bell userId={profile.id} initialUnread={count ?? 0} />
        </div>
        <main className="mx-auto max-w-6xl px-4 pb-16 lg:px-8">{children}</main>
      </div>
    </div>
  )
}
