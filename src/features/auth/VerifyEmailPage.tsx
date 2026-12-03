import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import { MailCheck } from 'lucide-react'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/utils'
import { resendVerification } from '@/api/auth'

export default function VerifyEmailPage() {
  const email = (useLocation().state as { email?: string } | null)?.email
  const [busy, setBusy] = useState(false)

  async function resend() {
    if (!email) return
    setBusy(true)
    try {
      await resendVerification(email)
      toast.success('Verification email sent again.')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Check your inbox"
      subtitle={email ? `We sent a verification link to ${email}.` : 'We sent you a verification link.'}
      footer={
        <Link to="/login" className="font-medium text-primary hover:underline">
          Back to log in
        </Link>
      }
    >
      <div className="flex flex-col items-center gap-4 text-center">
        <MailCheck className="h-12 w-12 text-primary" aria-hidden />
        <p className="text-sm text-muted-foreground">Open the link to confirm your email, then you can connect with your partner. Check spam if it does not arrive within a minute.</p>
        {email && (
          <Button variant="outline" loading={busy} onClick={resend}>
            Resend email
          </Button>
        )}
      </div>
    </AuthLayout>
  )
}
