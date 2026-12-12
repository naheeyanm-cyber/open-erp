'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'

type Item = { href: string; label: string; icon: string }

const MAIN: Item[] = [
  { href: '/', label: 'Dashboard', icon: '◧' },
  { href: '/time', label: 'Time & activity', icon: '◷' },
  { href: '/leave', label: 'Leave', icon: '☼' },
  { href: '/advances', label: 'Salary advances', icon: '¤' },
  { href: '/documents', label: 'Documents', icon: '▤' },
  { href: '/requests', label: 'Document requests', icon: '⇄' },
  { href: '/bank', label: 'Bank details', icon: '⌂' },
  { href: '/forms', label: 'Forms & lunch', icon: '☰' },
]

export function Nav({ isHR, name, email, signOut }: { isHR: boolean; name: string; email: string; signOut: () => Promise<void> }) {
  const path = usePathname()
  const [open, setOpen] = useState(false)
  const items = isHR ? [...MAIN, { href: '/admin', label: 'Admin', icon: '⚙' }] : MAIN
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href))

  return (
    <>
      <div className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-surface px-4 py-3 lg:hidden">
        <span className="font-semibold">OpenHR</span>
        <button className="btn btn-ghost btn-sm" onClick={() => setOpen(!open)} aria-label="Toggle menu">☰</button>
      </div>
      <aside className={`${open ? 'block' : 'hidden'} border-r border-line bg-surface lg:sticky lg:top-0 lg:block lg:h-screen lg:w-60 lg:shrink-0`}>
        <div className="flex h-full flex-col p-3">
          <Link href="/" className="mb-4 hidden items-center gap-2 px-2 py-1 lg:flex">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-sm font-bold text-accent-fg">O</span>
            <span className="font-semibold">OpenHR</span>
          </Link>
          <nav className="flex-1 space-y-0.5">
            {items.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                onClick={() => setOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${active(i.href) ? 'bg-accent/10 font-medium text-accent' : 'text-muted hover:bg-bg hover:text-text'}`}
              >
                <span className="w-4 text-center">{i.icon}</span>
                {i.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 border-t border-line px-2 pt-3">
            <div className="truncate text-sm font-medium">{name}</div>
            <div className="truncate text-xs text-muted">{email}</div>
            <form action={signOut}>
              <button className="mt-2 text-xs text-muted hover:text-text">Sign out</button>
            </form>
          </div>
        </div>
      </aside>
    </>
  )
}
