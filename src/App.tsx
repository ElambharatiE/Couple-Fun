import { useMemo, lazy, Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { AppRouter } from '@/routes/router'
import { AuthProvider } from '@/providers/AuthProvider'
import { ThemeProvider, useTheme } from '@/providers/ThemeProvider'
import { SetupRequired } from '@/components/common/SetupRequired'
import { hasBackend } from '@/lib/supabase'
import { env } from '@/lib/env'

const DemoTools = lazy(() => import('@/demo/DemoTools').then((m) => ({ default: m.DemoTools })))

function ThemedToaster() {
  const { resolved } = useTheme()
  return <Toaster theme={resolved} position="top-center" richColors closeButton />
}

export function App() {
  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } },
      }),
    [],
  )
  return (
    <ThemeProvider>
      <ThemedToaster />
      {hasBackend() ? (
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">
              Skip to content
            </a>
            <AppRouter />
            {env.demoMode && (
              <Suspense fallback={null}>
                <DemoTools />
              </Suspense>
            )}
          </AuthProvider>
        </QueryClientProvider>
      ) : (
        <SetupRequired />
      )}
    </ThemeProvider>
  )
}
