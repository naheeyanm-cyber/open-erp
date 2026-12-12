'use client'
import { useFormStatus } from 'react-dom'
import type { ReactNode } from 'react'

export function Submit({ children, variant = 'primary', confirm }: { children: ReactNode; variant?: 'primary' | 'ghost' | 'danger'; confirm?: string }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault()
      }}
      className={`btn btn-${variant}`}
    >
      {pending ? 'Working…' : children}
    </button>
  )
}
