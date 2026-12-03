import { useEffect, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from 'react-router-dom'
import { Check, X } from 'lucide-react'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/controls'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn, errorMessage } from '@/lib/utils'
import { isUsernameAvailable, signUp } from '@/api/auth'
import { passwordStrength, signUpSchema, usernameSchema, type SignUpValues } from './schemas'

type UsernameState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid'

function useUsernameAvailability(raw: string): UsernameState {
  const [state, setState] = useState<UsernameState>('idle')
  useEffect(() => {
    if (!raw) {
      setState('idle')
      return
    }
    if (!usernameSchema.safeParse(raw).success) {
      setState('invalid')
      return
    }
    setState('checking')
    let cancelled = false
    const t = window.setTimeout(() => {
      isUsernameAvailable(raw.toLowerCase())
        .then((ok) => !cancelled && setState(ok ? 'available' : 'taken'))
        .catch(() => !cancelled && setState('idle'))
    }, 400)
    return () => {
      cancelled = true
      window.clearTimeout(t)
    }
  }, [raw])
  return state
}

export default function SignupPage() {
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { ageConfirmed: false as unknown as true, termsAccepted: false as unknown as true },
  })

  const username = watch('username') ?? ''
  const password = watch('password') ?? ''
  const usernameState = useUsernameAvailability(username)
  const strength = passwordStrength(password)

  const submit = handleSubmit(async (values) => {
    setFormError(null)
    if (usernameState === 'taken') {
      setFormError('That username is already taken.')
      return
    }
    try {
      const result = await signUp({
        email: values.email,
        password: values.password,
        username: values.username,
        displayName: values.displayName.trim(),
      })
      if (result.needsVerification) navigate('/verify-email', { replace: true, state: { email: values.email.trim().toLowerCase() } })
      else navigate('/onboarding', { replace: true })
    } catch (e) {
      setFormError(errorMessage(e))
    }
  })

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Two people. One private little world."
      footer={
        <p>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Log in
          </Link>
        </p>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Your name" htmlFor="displayName" error={errors.displayName?.message}>
          <Input id="displayName" autoComplete="name" aria-invalid={!!errors.displayName} {...register('displayName')} />
        </Field>
        <Field
          label="Username"
          htmlFor="username"
          error={errors.username?.message ?? (usernameState === 'taken' ? 'That username is already taken' : undefined)}
          hint="Your partner will see this. 3–24 letters, numbers, . or _"
        >
          <div className="relative">
            <Input id="username" autoComplete="username" autoCapitalize="none" aria-invalid={!!errors.username || usernameState === 'taken'} {...register('username')} />
            <span className="absolute right-3 top-1/2 -translate-y-1/2" aria-live="polite">
              {usernameState === 'available' && <Check className="h-4 w-4 text-success" aria-label="Username available" />}
              {usernameState === 'taken' && <X className="h-4 w-4 text-destructive" aria-label="Username taken" />}
            </span>
          </div>
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...register('password')} />
          {password && (
            <div className="mt-2 flex items-center gap-2" aria-live="polite">
              <div className="flex flex-1 gap-1">
                {[1, 2, 3, 4].map((i) => (
                  <span key={i} className={cn('h-1.5 flex-1 rounded-full', i <= strength.score ? 'bg-primary' : 'bg-muted')} />
                ))}
              </div>
              <span className="text-xs text-muted-foreground">{strength.label}</span>
            </div>
          )}
        </Field>
        <Field label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
          <Input id="confirmPassword" type="password" autoComplete="new-password" aria-invalid={!!errors.confirmPassword} {...register('confirmPassword')} />
        </Field>

        <div className="space-y-3">
          <Controller
            control={control}
            name="ageConfirmed"
            render={({ field }) => (
              <div className="flex items-start gap-3">
                <Checkbox id="ageConfirmed" checked={field.value === true} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />
                <Label htmlFor="ageConfirmed" className="font-normal leading-snug">
                  I am at least 13 years old.
                </Label>
              </div>
            )}
          />
          {errors.ageConfirmed && (
            <p role="alert" className="text-xs text-destructive">
              {errors.ageConfirmed.message}
            </p>
          )}
          <Controller
            control={control}
            name="termsAccepted"
            render={({ field }) => (
              <div className="flex items-start gap-3">
                <Checkbox id="termsAccepted" checked={field.value === true} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />
                <Label htmlFor="termsAccepted" className="font-normal leading-snug">
                  I agree to the{' '}
                  <Link to="/terms" target="_blank" className="text-primary underline">
                    Terms
                  </Link>{' '}
                  and{' '}
                  <Link to="/privacy" target="_blank" className="text-primary underline">
                    Privacy Policy
                  </Link>
                  .
                </Label>
              </div>
            )}
          />
          {errors.termsAccepted && (
            <p role="alert" className="text-xs text-destructive">
              {errors.termsAccepted.message}
            </p>
          )}
        </div>

        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}
        <Button type="submit" variant="gradient" size="lg" className="w-full" loading={isSubmitting}>
          Create account
        </Button>
      </form>
    </AuthLayout>
  )
}
