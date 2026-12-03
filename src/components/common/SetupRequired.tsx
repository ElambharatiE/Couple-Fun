import { Logo } from './common'

export function SetupRequired() {
  return (
    <div className="gradient-hero flex min-h-dvh items-center justify-center px-4">
      <div className="glass w-full max-w-lg rounded-3xl p-8">
        <Logo to={null} />
        <h1 className="mt-6 text-2xl font-semibold">Almost there — backend setup needed</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          True Lover needs a Supabase project to store your private couple data. Nothing is faked: until it is configured, the app cannot sign anyone in.
        </p>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
          <li>
            Copy <code className="rounded bg-muted px-1">.env.example</code> to <code className="rounded bg-muted px-1">.env.local</code>.
          </li>
          <li>
            Set <code className="rounded bg-muted px-1">VITE_SUPABASE_URL</code> and <code className="rounded bg-muted px-1">VITE_SUPABASE_ANON_KEY</code>.
          </li>
          <li>
            Apply the SQL in <code className="rounded bg-muted px-1">supabase/migrations</code> (see README → Supabase setup).
          </li>
          <li>Restart the dev server.</li>
        </ol>
        <p className="mt-4 text-sm text-muted-foreground">
          Just exploring? Set <code className="rounded bg-muted px-1">VITE_DEMO_MODE=true</code> to run against an in-browser demo backend (data is local to your browser).
        </p>
      </div>
    </div>
  )
}
