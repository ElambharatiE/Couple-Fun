import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Logo } from '@/components/common/common'

/** Centered card layout for auth and onboarding screens. */
export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="gradient-hero flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="mb-6">
        <Logo />
      </div>
      <div className="glass w-full max-w-md animate-pop-in rounded-3xl p-6 sm:p-8">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
      <div className="mt-6 text-center text-sm text-muted-foreground">
        {footer}
        <p className="mt-3 text-xs">
          <Link to="/privacy" className="underline-offset-2 hover:underline">
            Privacy
          </Link>
          {' · '}
          <Link to="/terms" className="underline-offset-2 hover:underline">
            Terms
          </Link>
        </p>
      </div>
    </div>
  )
}
