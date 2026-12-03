import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/utils'
import { updatePassword } from '@/api/auth'
import { useAuth } from '@/providers/AuthProvider'
import { resetSchema } from './schemas'

export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const { signOut } = useAuth()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ password: string; confirmPassword: string }>({ resolver: zodResolver(resetSchema) })

  const submit = handleSubmit(async ({ password }) => {
    setFormError(null)
    try {
      await updatePassword(password)
      toast.success('Password updated. Please log in with your new password.')
      await signOut()
      navigate('/login', { replace: true })
    } catch (e) {
      setFormError(errorMessage(e))
    }
  })

  return (
    <AuthLayout title="Choose a new password" subtitle="Make it something only you would know.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="New password" htmlFor="password" error={errors.password?.message}>
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...register('password')} />
        </Field>
        <Field label="Confirm new password" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
          <Input id="confirmPassword" type="password" autoComplete="new-password" aria-invalid={!!errors.confirmPassword} {...register('confirmPassword')} />
        </Field>
        {formError && (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        )}
        <Button type="submit" variant="gradient" size="lg" className="w-full" loading={isSubmitting}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  )
}
