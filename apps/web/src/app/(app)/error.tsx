'use client'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-20 max-w-md rounded-xl border border-line bg-surface p-6 text-center">
      <h2 className="font-semibold">Something went wrong</h2>
      <p className="mt-2 text-sm text-muted">{error.message || 'Unexpected error'}</p>
      <button onClick={reset} className="btn btn-primary mt-4">Try again</button>
    </div>
  )
}
