import { Link } from 'react-router-dom'
import { HeartCrack } from 'lucide-react'
import { Logo } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/providers/AuthProvider'

export default function NotFoundPage() {
  const { user } = useAuth()
  return (
    <div className="gradient-hero flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <Logo />
      <HeartCrack className="mt-10 h-14 w-14 text-brand-rose" aria-hidden />
      <h1 className="mt-4 font-display text-4xl font-semibold">Page not found</h1>
      <p className="mt-2 max-w-md text-muted-foreground">We couldn&apos;t find that page. It may have moved, or the link might be mistyped.</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button asChild variant="gradient">
          <Link to="/">Go home</Link>
        </Button>
        {user ? (
          <Button asChild variant="outline">
            <Link to="/app">Open app</Link>
          </Button>
        ) : (
          <Button asChild variant="outline">
            <Link to="/login">Log in</Link>
          </Button>
        )}
      </div>
      <nav aria-label="Legal" className="mt-8 flex gap-5 text-sm text-muted-foreground">
        <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
        <Link to="/terms" className="hover:text-foreground">Terms</Link>
      </nav>
    </div>
  )
}
