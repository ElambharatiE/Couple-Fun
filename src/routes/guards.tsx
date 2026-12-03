import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/providers/AuthProvider'
import { CoupleProvider, useCouple } from '@/providers/CoupleProvider'
import { PresenceProvider } from '@/providers/PresenceProvider'
import { LoadingScreen, ErrorState } from '@/components/common/common'
import { AppShell } from '@/components/layout/AppShell'

/** Requires a signed-in user. Redirects to /login and remembers where they were going. */
export function RequireAuth() {
  const { user, loading, recovering } = useAuth()
  const location = useLocation()
  if (loading) return <LoadingScreen label="Opening your little world…" />
  if (recovering && location.pathname !== '/reset-password') return <Navigate to="/reset-password" replace />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return (
    <CoupleProvider>
      <Outlet />
    </CoupleProvider>
  )
}

/** Redirects signed-in users away from public auth pages. */
export function RedirectIfAuthed() {
  const { user, loading } = useAuth()
  if (loading) return <LoadingScreen />
  if (user) return <Navigate to="/app" replace />
  return <Outlet />
}

/** Requires a connected (active) couple; otherwise sends the user to onboarding. */
export function RequireCouple() {
  const { status, couple, error, refetch } = useCouple()
  if (status === 'loading') return <LoadingScreen label="Finding your partner…" />
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />
  if (status !== 'active' || !couple?.setup_completed_at) return <Navigate to="/onboarding" replace />
  return (
    <PresenceProvider>
      <AppShell />
    </PresenceProvider>
  )
}
