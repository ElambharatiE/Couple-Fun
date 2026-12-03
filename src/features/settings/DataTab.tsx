import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, HeartCrack, Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/providers/AuthProvider'
import { useCouple } from '@/providers/CoupleProvider'
import { disconnectCouple } from '@/api/couple'
import { deleteAccount, gatherExportData } from '@/api/settings'
import { errorMessage } from '@/lib/utils'
import { buildExport, exportFilename, friendlySettingsError, serializeExport } from './helpers'
import { SettingsSection } from './parts'

function downloadJson(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function DataTab() {
  const { user, signOut } = useAuth()
  const { couple, partner } = useCouple()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [exporting, setExporting] = useState(false)
  const [disconnectOpen, setDisconnectOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const partnerName = partner?.display_name ?? 'your partner'

  async function exportData() {
    if (!user) return
    setExporting(true)
    try {
      const input = await gatherExportData({ userId: user.id, email: user.email ?? null, couple })
      const data = buildExport(input)
      downloadJson(exportFilename(input.exportedAt), serializeExport(data))
      toast.success(`Exported ${data.counts.messages} messages, ${data.counts.memories} memories and more`)
    } catch (e) {
      toast.error(errorMessage(e, 'Could not export your data. Please try again.'))
    } finally {
      setExporting(false)
    }
  }

  async function disconnect() {
    try {
      await disconnectCouple()
      await queryClient.invalidateQueries({ queryKey: ['couple-context'] })
      toast.success('You are disconnected')
      navigate('/onboarding', { replace: true })
    } catch (e) {
      toast.error(friendlySettingsError(errorMessage(e)))
    }
  }

  async function removeAccount() {
    try {
      await deleteAccount()
    } catch (e) {
      toast.error(errorMessage(e))
      return
    }
    try {
      await signOut('local')
    } catch {
      // The account is already gone server-side; the local session is cleared on the next auth check.
    }
    toast.success('Your account has been deleted')
    navigate('/', { replace: true })
  }

  return (
    <div className="space-y-4">
      <SettingsSection
        title="Export my data"
        description="Download a JSON copy of your profile, private details and the shared data you can read: messages, memories and calendar events, plus the journal entries and wishlist items you wrote."
      >
        <p className="text-xs text-muted-foreground">
          Photos, videos and voice notes aren&apos;t included. Your partner&apos;s private journal entries and gift surprises are never exported. The file is created on this device and is not uploaded anywhere.
        </p>
        <Button variant="outline" loading={exporting} onClick={() => void exportData()}>
          <Download /> Download my data
        </Button>
      </SettingsSection>

      <SettingsSection title="Danger zone" tone="danger" description="These actions are serious. Export your data first if you want to keep a copy.">
        {couple?.status === 'active' && (
          <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-sans text-sm font-semibold">Disconnect from {partnerName}</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {partnerName} is told you disconnected and your shared space is archived for both of you. Neither of you can open its chat, memories, journal or other shared items afterwards. You can then create or join a new couple with a fresh code.
              </p>
            </div>
            <Button variant="destructive" className="shrink-0" onClick={() => setDisconnectOpen(true)}>
              <HeartCrack /> Disconnect
            </Button>
          </div>
        )}
        <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-sans text-sm font-semibold">Delete my account</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Permanently deletes your sign-in, profile, private details, notifications, messages you sent, journal entries and wishlist items. Your connection ends. Shared items you created together may stay in your partner&apos;s space without your name. This cannot be undone.
            </p>
          </div>
          <Button variant="destructive" className="shrink-0" onClick={() => setDeleteOpen(true)}>
            <Trash2 /> Delete account
          </Button>
        </div>
      </SettingsSection>

      <ConfirmDialog
        open={disconnectOpen}
        onOpenChange={setDisconnectOpen}
        title={`Disconnect from ${partnerName}?`}
        description="Your shared space will be archived and you will both lose access to it. Consider exporting your data first."
        confirmLabel="Disconnect"
        destructive
        requirePhrase="DISCONNECT"
        onConfirm={disconnect}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete your account?"
        description="This permanently deletes your account and personal data and cannot be undone. Export your data first if you want a copy."
        confirmLabel="Delete my account"
        destructive
        requirePhrase="DELETE"
        onConfirm={removeAccount}
      />
    </div>
  )
}
