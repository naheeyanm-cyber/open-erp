import { Field, Flash, type SP } from '@/components/ui'
import { signIn, signUp, sendMagicLink } from './actions'

export default async function LoginPage({ searchParams }: { searchParams: SP }) {
  const params = await searchParams
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-lg font-bold text-accent-fg">O</div>
          <h1 className="text-xl font-semibold">Sign in to OpenHR</h1>
          <p className="mt-1 text-sm text-muted">The first account created becomes the admin.</p>
        </div>
        <Flash params={params} />
        <form className="space-y-3 rounded-xl border border-line bg-surface p-5">
          <Field label="Full name (sign-up only)">
            <input name="full_name" className="input" autoComplete="name" />
          </Field>
          <Field label="Work email">
            <input name="email" type="email" required className="input" autoComplete="email" />
          </Field>
          <Field label="Password">
            <input name="password" type="password" className="input" autoComplete="current-password" />
          </Field>
          <div className="flex gap-2 pt-1">
            <button formAction={signIn} className="btn btn-primary flex-1">Sign in</button>
            <button formAction={signUp} className="btn btn-ghost flex-1">Create account</button>
          </div>
          <div className="border-t border-line pt-3">
            <button formAction={sendMagicLink} className="btn btn-ghost w-full">Email me a sign-in link</button>
          </div>
        </form>
      </div>
    </main>
  )
}
