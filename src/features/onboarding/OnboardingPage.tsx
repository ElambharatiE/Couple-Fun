import { useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Heart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingScreen, Logo } from '@/components/common/common'
import { useAuth } from '@/providers/AuthProvider'
import { useCouple, type CoupleStatus } from '@/providers/CoupleProvider'
import { fetchPrivateProfile } from '@/api/profile'
import { celebrate } from '@/lib/celebrate'
import { cn } from '@/lib/utils'
import { parseCoupleCode } from './code'
import { ProfileStep } from './ProfileStep'
import { ConnectStep } from './ConnectStep'
import { DetailsStep } from './DetailsStep'

const STEPS = ['About you', 'Connect', 'Your story'] as const

function Stepper({ current }: { current: 0 | 1 | 2 }) {
  return (
    <ol className="mb-6 flex items-center justify-center gap-2" aria-label="Setup progress">
      {STEPS.map((label, i) => (
        <li key={label} className="flex items-center gap-2" aria-current={i === current ? 'step' : undefined}>
          <span
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold',
              i <= current ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
            )}
          >
            {i + 1}
          </span>
          <span className={cn('hidden text-sm sm:inline', i === current ? 'font-medium' : 'text-muted-foreground')}>{label}</span>
          {i < STEPS.length - 1 && <span className="h-px w-6 bg-border" aria-hidden />}
        </li>
      ))}
    </ol>
  )
}

function Connected({ onContinue }: { onContinue: () => void }) {
  useEffect(() => celebrate('big'), [])
  return (
    <div className="flex animate-pop-in flex-col items-center gap-4 py-6 text-center">
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-brand-rose to-brand-burgundy shadow-glow">
        <Heart className="h-10 w-10 fill-white text-white" aria-hidden />
      </div>
      <h2 className="text-3xl font-semibold">You two are officially connected</h2>
      <p className="max-w-sm text-muted-foreground">Welcome to your little world. Let&apos;s add a few details about your story.</p>
      <Button variant="gradient" size="lg" onClick={onContinue}>
        Continue
      </Button>
    </div>
  )
}

export default function OnboardingPage() {
  const { user } = useAuth()
  const { status, couple } = useCouple()
  const [params] = useSearchParams()
  const invite = parseCoupleCode(params.get('code') ?? '') ?? ''
  const [profileSaved, setProfileSaved] = useState(false)
  const [celebrated, setCelebrated] = useState(false)
  const [initialStatus, setInitialStatus] = useState<CoupleStatus | null>(null)

  const priv = useQuery({
    queryKey: ['profile-private', user?.id],
    queryFn: () => fetchPrivateProfile(user?.id as string),
    enabled: Boolean(user),
  })

  useEffect(() => {
    if (initialStatus === null && status !== 'loading') setInitialStatus(status)
  }, [status, initialStatus])

  if (status === 'loading' || priv.isLoading || initialStatus === null) return <LoadingScreen label="Setting things up…" />
  if (status === 'active' && couple?.setup_completed_at) return <Navigate to="/app" replace />

  const needsProfile = !profileSaved && !priv.data?.date_of_birth
  const showCelebration = status === 'active' && initialStatus !== 'active' && !celebrated
  const step: 0 | 1 | 2 = status === 'active' ? 2 : needsProfile ? 0 : 1

  let title = 'Tell us about you'
  let subtitle = 'A few details so your partner recognises you.'
  if (step === 1) {
    title = 'Connect with your partner'
    subtitle = 'Create a code to share, or enter the one your partner sent you.'
  } else if (step === 2) {
    title = 'Your story'
    subtitle = 'All optional. You can change any of this later in settings.'
  }

  return (
    <div className="gradient-hero min-h-dvh px-4 py-10">
      <div className="mx-auto flex max-w-3xl flex-col items-center">
        <div className="mb-6">
          <Logo />
        </div>
        <div className="glass w-full max-w-2xl rounded-3xl p-6 sm:p-8">
          {showCelebration ? (
            <Connected onContinue={() => setCelebrated(true)} />
          ) : (
            <>
              <Stepper current={step} />
              <h1 className="text-2xl font-semibold">{title}</h1>
              <p className="mb-6 mt-1 text-sm text-muted-foreground">{subtitle}</p>
              {step === 0 && <ProfileStep onDone={() => setProfileSaved(true)} />}
              {step === 1 && <ConnectStep initialCode={invite} />}
              {step === 2 && <DetailsStep />}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
