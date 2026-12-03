import type { ReactNode } from 'react'
import { AlertTriangle, Heart, Loader2, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/card'
import { Label } from '@/components/ui/label'

export function Logo({ className, withText = true, to = '/' }: { className?: string; withText?: boolean; to?: string | null }) {
  const inner = (
    <span className={cn('inline-flex items-center gap-2 font-display text-xl font-semibold', className)}>
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-rose to-brand-burgundy text-white shadow-soft">
        <Heart className="h-5 w-5 animate-heartbeat" fill="currentColor" aria-hidden />
      </span>
      {withText && <span className="text-gradient">True Lover</span>}
    </span>
  )
  return to ? (
    <Link to={to} aria-label="True Lover home">
      {inner}
    </Link>
  ) : (
    inner
  )
}

export function PageHeader({
  title,
  description,
  icon: Icon,
  actions,
}: {
  title: string
  description?: string
  icon?: LucideIcon
  actions?: ReactNode
}) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        {Icon && (
          <span className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
            <Icon className="h-5 w-5" aria-hidden />
          </span>
        )}
        <div>
          <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
          {description && <p className="mt-1 max-w-xl text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function EmptyState({
  icon: Icon = Heart,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon
  title: string
  description?: string
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed bg-card/40 px-6 py-12 text-center', className)}>
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <h3 className="text-lg font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry, title = "We couldn't load this" }: { error?: unknown; onRetry?: () => void; title?: string }) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined
  return (
    <div role="alert" className="flex flex-col items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
      <AlertTriangle className="mb-3 h-8 w-8 text-destructive" aria-hidden />
      <h3 className="text-lg font-semibold">{title}</h3>
      {message && <p className="mt-1 max-w-md text-sm text-muted-foreground">{message}</p>}
      {onRetry && (
        <Button variant="outline" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  )
}

/** Shown when an optional third-party integration is not configured. Never fakes a working feature. */
export function IntegrationUnavailable({ name, envVars, docs }: { name: string; envVars?: string[]; docs?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-primary/30 bg-accent/40 p-5 text-sm" role="status">
      <p className="font-medium">{name} isn&apos;t configured on this server yet.</p>
      <p className="mt-1 text-muted-foreground">
        {envVars?.length ? (
          <>
            Add <code className="rounded bg-muted px-1">{envVars.join('</code>, <code className="rounded bg-muted px-1">')}</code> to enable it.
          </>
        ) : (
          'The app owner needs to complete setup to enable this.'
        )}{' '}
        {docs ?? 'See docs/EXTERNAL_SERVICES.md.'}
      </p>
    </div>
  )
}

export function LoadingScreen({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 text-muted-foreground" role="status" aria-live="polite">
      <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden />
      <span className="text-sm">{label}</span>
    </div>
  )
}

export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full" />
      ))}
    </div>
  )
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string
  htmlFor: string
  error?: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
