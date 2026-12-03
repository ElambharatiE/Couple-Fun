import { useRouteError } from 'react-router-dom'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Last-resort screen for render errors and failed lazy chunk loads (for example after a new deploy). */
export function RouteError() {
  const error = useRouteError()
  const isChunkError = error instanceof Error && /dynamically imported module|Importing a module script failed|Loading chunk/i.test(error.message)

  return (
    <div role="alert" className="gradient-hero flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <TriangleAlert className="h-12 w-12 text-brand-rose" aria-hidden />
      <h1 className="mt-4 font-display text-3xl font-semibold">Something went wrong</h1>
      <p className="mt-2 max-w-md text-muted-foreground">
        {isChunkError
          ? 'A new version of True Lover is available. Reload to continue.'
          : 'This page hit an unexpected problem. Your data is safe. Try again, or head back home.'}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button variant="gradient" onClick={() => window.location.reload()}>
          Reload
        </Button>
        <Button variant="outline" onClick={() => window.location.assign('/')}>
          Go home
        </Button>
      </div>
    </div>
  )
}
