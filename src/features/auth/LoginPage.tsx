import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Mail, Phone } from 'lucide-react'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls'
import { env } from '@/lib/env'
import { errorMessage } from '@/lib/utils'
import { sendPhoneOtp, signIn, verifyPhoneOtp } from '@/api/auth'
import { loginSchema, otpSchema, phoneSchema, type LoginValues } from './schemas'

function EmailLogin({ onDone }: { onDone: () => void }) {
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })

  const submit = handleSubmit(async ({ email, password }) => {
    setFormError(null)
    try {
      await signIn(email, password)
      onDone()
    } catch (e) {
      const msg = errorMessage(e)
      setFormError(/invalid login/i.test(msg) ? 'That email and password do not match.' : msg)
    }
  })

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Email" htmlFor="email" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register('email')} />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password?.message}>
        <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...register('password')} />
      </Field>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="flex items-center justify-between text-sm">
        <Link to="/forgot-password" className="text-primary hover:underline">
          Forgot password?
        </Link>
      </div>
      <Button type="submit" variant="gradient" className="w-full" size="lg" loading={isSubmitting}>
        Log in
      </Button>
    </form>
  )
}

function PhoneLogin({ onDone }: { onDone: () => void }) {
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send() {
    const parsed = phoneSchema.safeParse(phone)
    if (!parsed.success) return setError(parsed.error.issues[0].message)
    setBusy(true)
    setError(null)
    try {
      await sendPhoneOtp(parsed.data)
      setSent(true)
      toast.success('Code sent. Check your messages.')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function verify() {
    const parsed = otpSchema.safeParse(code)
    if (!parsed.success) return setError(parsed.error.issues[0].message)
    setBusy(true)
    setError(null)
    try {
      await verifyPhoneOtp(phone.trim(), parsed.data)
      onDone()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <Field label="Phone number" htmlFor="phone" hint="International format, e.g. +14155550123">
        <Input id="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={sent} />
      </Field>
      {sent && (
        <Field label="6-digit code" htmlFor="otp">
          <Input id="otp" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {sent ? (
        <Button className="w-full" size="lg" variant="gradient" loading={busy} onClick={verify}>
          Verify and log in
        </Button>
      ) : (
        <Button className="w-full" size="lg" variant="gradient" loading={busy} onClick={send}>
          Send code
        </Button>
      )}
      <p className="text-xs text-muted-foreground">Phone sign-in requires an SMS provider configured in Supabase Auth.</p>
    </div>
  )
}

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from
  const done = () => navigate(from && from.startsWith('/') ? from : '/app', { replace: true })

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Your little world is waiting."
      footer={
        <p>
          New here?{' '}
          <Link to="/signup" className="font-medium text-primary hover:underline">
            Create your account
          </Link>
        </p>
      }
    >
      {env.phoneAuth ? (
        <Tabs defaultValue="email">
          <TabsList className="mb-4 w-full">
            <TabsTrigger value="email" className="flex-1">
              <Mail className="h-4 w-4" /> Email
            </TabsTrigger>
            <TabsTrigger value="phone" className="flex-1">
              <Phone className="h-4 w-4" /> Phone
            </TabsTrigger>
          </TabsList>
          <TabsContent value="email">
            <EmailLogin onDone={done} />
          </TabsContent>
          <TabsContent value="phone">
            <PhoneLogin onDone={done} />
          </TabsContent>
        </Tabs>
      ) : (
        <EmailLogin onDone={done} />
      )}
    </AuthLayout>
  )
}
