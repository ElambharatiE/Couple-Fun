import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation } from '@tanstack/react-query'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { KeyRound, LogOut, MonitorSmartphone, ShieldCheck } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/providers/AuthProvider'
import { updateEmail, updatePassword } from '@/api/auth'
import { cn, errorMessage } from '@/lib/utils'
import { passwordStrength } from './helpers'
import { SettingsSection } from './parts'

const passwordSchema = z
  .object({
    password: z.string().min(8, 'Use at least 8 characters.').max(72, 'Use at most 72 characters.'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'The passwords do not match.' })
type PasswordForm = z.infer<typeof passwordSchema>

const emailSchema = z.object({ email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address.')) })
type EmailForm = z.infer<typeof emailSchema>

const STRENGTH_SEGMENT = ['', 'bg-destructive', 'bg-amber-500', 'bg-success', 'bg-success']

function PasswordSection() {
  const form = useForm<PasswordForm>({ resolver: zodResolver(passwordSchema), defaultValues: { password: '', confirm: '' } })
  const { register, handleSubmit, watch, reset, formState } = form
  const strength = passwordStrength(watch('password'))
  const typed = watch('password').length > 0
  const change = useMutation({
    mutationFn: (v: PasswordForm) => updatePassword(v.password),
    onSuccess: () => {
      toast.success('Password updated')
      reset()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <SettingsSection title="Change password" description="Choose a password you don't use anywhere else.">
      <form onSubmit={handleSubmit((v) => change.mutate(v))} className="space-y-4" noValidate>
        <Field label="New password" htmlFor="new-password" error={formState.errors.password?.message}>
          <Input id="new-password" type="password" autoComplete="new-password" aria-invalid={Boolean(formState.errors.password)} {...register('password')} />
        </Field>
        {typed && (
          <div aria-live="polite" className="space-y-1.5">
            <div className="flex gap-1" role="img" aria-label={`Password strength: ${strength.label}`}>
              {[1, 2, 3, 4].map((i) => (
                <span key={i} className={cn('h-1.5 flex-1 rounded-full bg-secondary', i <= strength.score && STRENGTH_SEGMENT[strength.score])} />
              ))}
            </div>
            <p className="text-xs">
              Strength: <strong>{strength.label}</strong>
              {strength.hints[0] && <span className="text-muted-foreground"> — {strength.hints[0]}</span>}
            </p>
          </div>
        )}
        <Field label="Confirm new password" htmlFor="confirm-password" error={formState.errors.confirm?.message}>
          <Input id="confirm-password" type="password" autoComplete="new-password" aria-invalid={Boolean(formState.errors.confirm)} {...register('confirm')} />
        </Field>
        <Button type="submit" variant="gradient" loading={change.isPending}>
          <KeyRound /> Update password
        </Button>
      </form>
    </SettingsSection>
  )
}

function EmailSection() {
  const { user } = useAuth()
  const [sentTo, setSentTo] = useState<string | null>(null)
  const form = useForm<EmailForm>({ resolver: zodResolver(emailSchema), defaultValues: { email: '' } })
  const { register, handleSubmit, reset, setError, formState } = form
  const change = useMutation({
    mutationFn: (v: EmailForm) => updateEmail(v.email),
    onSuccess: (_d, v) => {
      setSentTo(v.email)
      reset()
    },
    onError: (e) => setError('email', { message: errorMessage(e) }),
  })
  return (
    <SettingsSection title="Email address" description={<>Signed in as <strong>{user?.email ?? 'unknown'}</strong>.</>}>
      <form
        onSubmit={handleSubmit((v) => {
          if (v.email === user?.email?.toLowerCase()) {
            setError('email', { message: 'That is already your email address.' })
            return
          }
          change.mutate(v)
        })}
        className="space-y-4"
        noValidate
      >
        <Field label="New email address" htmlFor="new-email" error={formState.errors.email?.message}>
          <Input id="new-email" type="email" autoComplete="email" aria-invalid={Boolean(formState.errors.email)} {...register('email')} />
        </Field>
        <Button type="submit" variant="outline" loading={change.isPending}>
          Change email
        </Button>
      </form>
      {sentTo && (
        <p role="status" className="rounded-xl bg-accent/60 p-3 text-sm">
          We sent a confirmation link to <strong>{sentTo}</strong>. Your email changes once you open it. Depending on server settings you may also need to confirm from your current address.
        </p>
      )}
    </SettingsSection>
  )
}

function SessionsSection() {
  const { session, user, signOut } = useAuth()
  const [allOpen, setAllOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function logout(scope: 'local' | 'global') {
    try {
      await signOut(scope)
      toast.success(scope === 'global' ? 'Signed out everywhere' : 'Signed out')
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const provider = typeof user?.app_metadata?.provider === 'string' ? user.app_metadata.provider : 'email'
  const rows: [string, string][] = [
    ['Account', user?.email ?? '—'],
    ['Sign-in method', provider],
    ['Last sign-in', user?.last_sign_in_at ? format(new Date(user.last_sign_in_at), 'PPp') : '—'],
    ['Session refreshes by', session?.expires_at ? format(new Date(session.expires_at * 1000), 'PPp') : '—'],
    ['This device', typeof navigator !== 'undefined' ? navigator.userAgent : '—'],
  ]

  return (
    <SettingsSection
      title="Devices & sessions"
      description="Supabase doesn't let an app list other signed-in devices, so we can only show this session. If you lost a device or suspect someone else has access, sign out everywhere and change your password."
    >
      <dl className="divide-y rounded-xl border bg-background/40 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:justify-between sm:gap-4">
            <dt className="shrink-0 text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words font-medium sm:text-right">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          loading={busy}
          onClick={async () => {
            setBusy(true)
            await logout('local')
            setBusy(false)
          }}
        >
          <LogOut /> Log out this device
        </Button>
        <Button variant="outline" onClick={() => setAllOpen(true)}>
          <MonitorSmartphone /> Log out all devices
        </Button>
      </div>
      <ConfirmDialog
        open={allOpen}
        onOpenChange={setAllOpen}
        title="Log out of all devices?"
        description="Every device signed in to your account, including this one, will be signed out. You'll need to log in again everywhere."
        confirmLabel="Log out everywhere"
        destructive
        onConfirm={() => logout('global')}
      />
    </SettingsSection>
  )
}

export function SecurityTab() {
  return (
    <div className="space-y-4">
      <PasswordSection />
      <EmailSection />
      <SessionsSection />
      <SettingsSection title="Two-factor authentication" description="Not configurable from inside the app.">
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          Multi-factor authentication is a server-side feature that the app owner enables in the Supabase dashboard (Authentication → Multi-Factor). True Lover has no in-app MFA setup yet, so we can&apos;t turn it on for your account from here.
        </p>
      </SettingsSection>
    </div>
  )
}
