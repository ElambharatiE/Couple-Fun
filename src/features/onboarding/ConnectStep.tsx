import { useCallback, useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Copy, Heart, Loader2, ScanLine, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useCouple } from '@/providers/CoupleProvider'
import { createCouple, joinCouple, type JoinStatus } from '@/api/couple'
import { browserTimezone } from '@/lib/constants'
import { errorMessage } from '@/lib/utils'
import { coupleInviteLink, formatCodeInput, parseCoupleCode } from './code'
import { QrScanner, canScanQr } from './QrScanner'

const JOIN_MESSAGES: Record<Exclude<JoinStatus, 'connected'>, string> = {
  invalid_code: 'That code is not valid, or it has already been used. Check it with your partner.',
  already_connected: 'Your account is already connected to a partner.',
  own_code: 'That is your own code. Share it with your partner instead.',
  rate_limited: 'Too many attempts. Please wait a while before trying again.',
}

function CreateCard() {
  const { status, couple, refetch } = useCouple()
  const [busy, setBusy] = useState(false)

  async function create() {
    setBusy(true)
    try {
      await createCouple(browserTimezone())
      await refetch()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (status !== 'pending' || !couple) {
    return (
      <Card className="space-y-3 p-5">
        <h2 className="text-lg font-semibold">Start your couple</h2>
        <p className="text-sm text-muted-foreground">Create a private code and share it with your partner. Only they can use it, once.</p>
        <Button variant="gradient" loading={busy} onClick={create}>
          <Heart className="h-4 w-4" /> Create my couple code
        </Button>
      </Card>
    )
  }

  const link = coupleInviteLink(window.location.origin, couple.code)
  async function copy() {
    try {
      await navigator.clipboard.writeText(couple?.code ?? '')
      toast.success('Code copied')
    } catch {
      toast.error('Could not copy. Select the code and copy it manually.')
    }
  }
  async function share() {
    try {
      await navigator.share({ title: 'Join me on True Lover', text: `Join me on True Lover with code ${couple?.code}`, url: link })
    } catch {
      /* share dismissed */
    }
  }

  return (
    <Card className="space-y-4 p-5 text-center">
      <h2 className="text-lg font-semibold">Share this with your partner</h2>
      <div className="mx-auto w-fit rounded-2xl bg-white p-3 shadow-soft">
        <QRCodeSVG value={link} size={168} fgColor="#4a1530" title="Couple invite QR code" />
      </div>
      <p className="font-mono text-2xl font-bold tracking-widest" aria-label={`Couple code ${couple.code}`}>
        {couple.code}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" onClick={copy}>
          <Copy className="h-4 w-4" /> Copy code
        </Button>
        {typeof navigator.share === 'function' && (
          <Button variant="outline" size="sm" onClick={share}>
            <Share2 className="h-4 w-4" /> Share
          </Button>
        )}
      </div>
      <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" /> Waiting for your partner to join…
      </p>
    </Card>
  )
}

function JoinCard({ initialCode }: { initialCode: string }) {
  const { refetch } = useCouple()
  const [code, setCode] = useState(formatCodeInput(initialCode))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)

  const join = useCallback(
    async (raw: string) => {
      const parsed = parseCoupleCode(raw)
      if (!parsed) {
        setError('Codes look like TL-ABC234.')
        return
      }
      setBusy(true)
      setError(null)
      try {
        const result = await joinCouple(parsed)
        if (result.status === 'connected') await refetch()
        else setError(JOIN_MESSAGES[result.status])
      } catch (e) {
        setError(errorMessage(e))
      } finally {
        setBusy(false)
      }
    },
    [refetch],
  )

  useEffect(() => {
    setCode(formatCodeInput(initialCode))
  }, [initialCode])

  const onScanned = useCallback(
    (scanned: string) => {
      setScanning(false)
      setCode(scanned)
      void join(scanned)
    },
    [join],
  )

  return (
    <Card className="space-y-3 p-5">
      <h2 className="text-lg font-semibold">I have a code</h2>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void join(code)
        }}
      >
        <Label htmlFor="join-code">Your partner&apos;s code</Label>
        <Input
          id="join-code"
          value={code}
          onChange={(e) => setCode(formatCodeInput(e.target.value))}
          placeholder="TL-ABC234"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="font-mono tracking-widest"
          aria-invalid={!!error}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="gradient" loading={busy} disabled={code.length < 9}>
            Connect
          </Button>
          {canScanQr() && !scanning && (
            <Button type="button" variant="outline" onClick={() => setScanning(true)}>
              <ScanLine className="h-4 w-4" /> Scan QR
            </Button>
          )}
        </div>
      </form>
      {scanning && <QrScanner onCode={onScanned} onClose={() => setScanning(false)} />}
    </Card>
  )
}

export function ConnectStep({ initialCode }: { initialCode: string }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <CreateCard />
      <JoinCard initialCode={initialCode} />
    </div>
  )
}
