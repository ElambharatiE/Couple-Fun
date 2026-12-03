import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Check, Flag, Monitor, Moon, ShieldOff, Sun, UserX, type LucideIcon } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { ErrorState, Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/input'
import { Avatar } from '@/components/ui/controls'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { useAuth } from '@/providers/AuthProvider'
import { useCouple } from '@/providers/CoupleProvider'
import { useTheme, type ThemePreference } from '@/providers/ThemeProvider'
import { useAvatarUrl } from '@/hooks/useSignedUrl'
import { blockUser, fetchBlocks, reportUser, unblockUser, type ReportReason } from '@/api/profile'
import { cn, errorMessage } from '@/lib/utils'
import { NOTIFICATION_PREF_OPTIONS, friendlySettingsError, prefsToToggles, togglesToPrefs } from './helpers'
import { SettingsSection, ToggleRow, selectClass, useProfileMutation } from './parts'

// ---------------------------------------------------------------------------
// Appearance
// ---------------------------------------------------------------------------
const THEMES: { value: ThemePreference; label: string; description: string; icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', description: 'Warm cream and blush.', icon: Sun },
  { value: 'dark', label: 'Dark', description: 'Easy on the eyes at night.', icon: Moon },
  { value: 'system', label: 'System', description: 'Match your device setting.', icon: Monitor },
]

export function AppearanceTab() {
  const { theme, setTheme } = useTheme()
  const save = useProfileMutation()
  function choose(value: ThemePreference) {
    setTheme(value)
    save.mutate({ theme: value })
  }
  return (
    <SettingsSection title="Theme" description="Your choice is saved to your account, so it follows you to other devices.">
      <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
        {THEMES.map((t) => {
          const active = theme === t.value
          return (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(t.value)}
              className={cn(
                'relative flex flex-col items-start gap-1 rounded-2xl border p-4 text-left transition-all hover:bg-accent/50',
                active && 'border-primary bg-accent/60 shadow-glow',
              )}
            >
              <t.icon className="h-5 w-5 text-primary" aria-hidden />
              <span className="text-sm font-medium">{t.label}</span>
              <span className="text-xs text-muted-foreground">{t.description}</span>
              {active && <Check className="absolute right-3 top-3 h-4 w-4 text-primary" aria-hidden />}
            </button>
          )
        })}
      </div>
    </SettingsSection>
  )
}

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------
const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: 'harassment', label: 'Harassment' },
  { value: 'abuse', label: 'Abuse' },
  { value: 'inappropriate_content', label: 'Inappropriate content' },
  { value: 'spam', label: 'Spam' },
  { value: 'other', label: 'Something else' },
]

function ReportDialog({ open, onOpenChange, partnerName, partnerId }: { open: boolean; onOpenChange: (o: boolean) => void; partnerName: string; partnerId: string }) {
  const { user } = useAuth()
  const [reason, setReason] = useState<ReportReason>('harassment')
  const [details, setDetails] = useState('')
  const report = useMutation({
    mutationFn: () => reportUser(user?.id as string, partnerId, reason, details.trim()),
    onSuccess: () => {
      toast.success('Report sent. Thank you for telling us.')
      setDetails('')
      onOpenChange(false)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report {partnerName}</DialogTitle>
          <DialogDescription>
            Reports are stored privately for the people who run this app to review. Your partner is not notified. If you are in danger, please contact local emergency services.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            report.mutate()
          }}
        >
          <Field label="Reason" htmlFor="report-reason">
            <select id="report-reason" className={selectClass} value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
              {REPORT_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Details (optional)" htmlFor="report-details" hint={`${details.length}/1000`}>
            <Textarea id="report-details" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" loading={report.isPending}>
              Send report
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function BlockedRow({ name, avatarPath, onUnblock, busy }: { name: string; avatarPath: string | null; onUnblock: () => void; busy: boolean }) {
  const url = useAvatarUrl(avatarPath)
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl border bg-background/40 p-3">
      <span className="flex min-w-0 items-center gap-3">
        <Avatar name={name} src={url} size="sm" />
        <span className="truncate text-sm font-medium">{name}</span>
      </span>
      <Button variant="outline" size="sm" onClick={onUnblock} loading={busy} aria-label={`Unblock ${name}`}>
        Unblock
      </Button>
    </li>
  )
}

export function PrivacyTab() {
  const { user, profile } = useAuth()
  const { partner, partnerId, status } = useCouple()
  const queryClient = useQueryClient()
  const save = useProfileMutation()
  const [blockOpen, setBlockOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)

  const blocks = useQuery({
    queryKey: ['blocks', user?.id],
    queryFn: () => fetchBlocks(user?.id as string),
    enabled: Boolean(user),
  })
  const refreshBlocks = () => queryClient.invalidateQueries({ queryKey: ['blocks', user?.id] })
  const unblock = useMutation({
    mutationFn: (blockedId: string) => unblockUser(user?.id as string, blockedId),
    onSuccess: async () => {
      await refreshBlocks()
      toast.success('Unblocked')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (!profile) return null
  const partnerBlocked = Boolean(partnerId && blocks.data?.includes(partnerId))
  const partnerName = partner?.display_name ?? 'your partner'

  async function doBlock() {
    if (!user || !partnerId) return
    try {
      await blockUser(user.id, partnerId)
      await refreshBlocks()
      toast.success(`${partnerName} is blocked`)
    } catch (e) {
      toast.error(friendlySettingsError(errorMessage(e)))
    }
  }

  return (
    <div className="space-y-4">
      <SettingsSection title="What your partner can see" description="These settings only affect what is shared with your partner.">
        <ToggleRow
          id="show-online"
          label="Show when I'm online"
          description="Lets your partner see a green dot when you're in the app and your typing indicator. Turn off to appear offline."
          checked={profile.show_online_status}
          onCheckedChange={(v) => save.mutate({ show_online_status: v })}
        />
        <ToggleRow
          id="read-receipts"
          label="Read receipts"
          description="Lets your partner see when you've read their messages. When off, they won't see “read” on messages you open."
          checked={profile.read_receipts}
          onCheckedChange={(v) => save.mutate({ read_receipts: v })}
        />
        <ToggleRow
          id="auto-download"
          label="Auto-download media"
          description="Loads photos and videos from chat automatically. Turn off to save data and tap to load instead."
          checked={profile.media_auto_download}
          onCheckedChange={(v) => save.mutate({ media_auto_download: v })}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Profile visibility</legend>
          <div role="radiogroup" aria-label="Profile visibility" className="grid gap-3 sm:grid-cols-2">
            {[
              { value: 'partner_basic', label: 'Basic profile', description: 'Your partner sees your name, username and photo only.' },
              { value: 'partner_full', label: 'Full profile', description: 'Also shares your private details: date of birth, gender, phone and relationship info.' },
            ].map((o) => {
              const active = profile.profile_visibility === o.value
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => save.mutate({ profile_visibility: o.value })}
                  className={cn('relative rounded-2xl border p-4 text-left transition-all hover:bg-accent/50', active && 'border-primary bg-accent/60 shadow-glow')}
                >
                  <span className="text-sm font-medium">{o.label}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{o.description}</span>
                  {active && <Check className="absolute right-3 top-3 h-4 w-4 text-primary" aria-hidden />}
                </button>
              )
            })}
          </div>
        </fieldset>
      </SettingsSection>

      <SettingsSection
        title="Blocking & reporting"
        description="Tools for when something doesn't feel right. Your partner isn't sent a notification about either, and neither disconnects you."
      >
        {partnerId && status === 'active' && (
          <div className="flex flex-wrap gap-2">
            {partnerBlocked ? (
              <Button variant="outline" loading={unblock.isPending} onClick={() => unblock.mutate(partnerId)}>
                <ShieldOff /> Unblock {partnerName}
              </Button>
            ) : (
              <Button variant="outline" onClick={() => setBlockOpen(true)}>
                <UserX /> Block {partnerName}
              </Button>
            )}
            <Button variant="outline" onClick={() => setReportOpen(true)}>
              <Flag /> Report {partnerName}
            </Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          While someone is blocked, neither of you can send chat messages in your shared space. Everything else stays as it is. You can unblock at any time. To end the connection entirely, use “Disconnect couple” under Data &amp; account.
        </p>
        <div>
          <h3 className="mb-2 font-sans text-sm font-semibold">Blocked users</h3>
          {blocks.isLoading ? (
            <p className="text-sm text-muted-foreground" role="status">Loading…</p>
          ) : blocks.error ? (
            <ErrorState error={blocks.error} onRetry={() => void blocks.refetch()} />
          ) : (blocks.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">You haven&apos;t blocked anyone.</p>
          ) : (
            <ul className="space-y-2">
              {(blocks.data ?? []).map((id) => (
                <BlockedRow
                  key={id}
                  name={id === partnerId ? partnerName : 'Former partner'}
                  avatarPath={id === partnerId ? (partner?.avatar_path ?? null) : null}
                  busy={unblock.isPending && unblock.variables === id}
                  onUnblock={() => unblock.mutate(id)}
                />
              ))}
            </ul>
          )}
        </div>
      </SettingsSection>

      <ConfirmDialog
        open={blockOpen}
        onOpenChange={setBlockOpen}
        title={`Block ${partnerName}?`}
        description="Neither of you will be able to send chat messages while the block is on. You stay connected and can unblock whenever you like."
        confirmLabel="Block"
        destructive
        onConfirm={doBlock}
      />
      {partnerId && <ReportDialog open={reportOpen} onOpenChange={setReportOpen} partnerName={partnerName} partnerId={partnerId} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
export function NotificationsTab() {
  const { profile } = useAuth()
  const save = useProfileMutation()
  if (!profile) return null
  const toggles = prefsToToggles(profile.notification_prefs)

  function set(changes: Record<string, boolean>) {
    save.mutate({ notification_prefs: togglesToPrefs(profile?.notification_prefs, changes) })
  }
  const allOn = NOTIFICATION_PREF_OPTIONS.every((o) => toggles[o.key])
  const bulk = (value: boolean) => Object.fromEntries(NOTIFICATION_PREF_OPTIONS.map((o) => [o.key, value]))

  return (
    <div className="space-y-4">
      <SettingsSection
        title="In-app notifications"
        description="Choose what appears in your Notifications list and as a pop-up while you're using the app. Turned-off types are never created for you."
      >
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={allOn} onClick={() => set(bulk(true))}>
            Turn all on
          </Button>
          <Button variant="outline" size="sm" disabled={NOTIFICATION_PREF_OPTIONS.every((o) => !toggles[o.key])} onClick={() => set(bulk(false))}>
            Turn all off
          </Button>
        </div>
        {NOTIFICATION_PREF_OPTIONS.map((o) => (
          <ToggleRow
            key={o.key}
            id={`pref-${o.key}`}
            label={o.label}
            description={o.description}
            checked={toggles[o.key]}
            onCheckedChange={(v) => set({ [o.key]: v })}
          />
        ))}
      </SettingsSection>
      <SettingsSection title="Browser & phone push" description="Not available yet.">
        <p className="text-sm text-muted-foreground">
          True Lover does <strong>not</strong> send browser or phone push notifications yet. Notifications only appear inside the app (the bell icon and pop-ups while it is open), so you won&apos;t be alerted when the app is closed.
        </p>
      </SettingsSection>
    </div>
  )
}
