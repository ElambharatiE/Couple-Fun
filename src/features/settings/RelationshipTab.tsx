import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { toast } from 'sonner'
import { Camera, Copy, Flame, Heart, Share2, Trash2 } from 'lucide-react'
import { Field, EmptyState } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/controls'
import { useAuth } from '@/providers/AuthProvider'
import { useCouple } from '@/providers/CoupleProvider'
import { useSignedUrl } from '@/hooks/useSignedUrl'
import { updateCoupleDetails, type CoupleDetailsPatch } from '@/api/couple'
import { uploadCoupleMedia, validateMediaFile } from '@/api/media'
import { browserTimezone, TIMEZONES } from '@/lib/constants'
import { errorMessage, formatPoints } from '@/lib/utils'
import { futureDateError, friendlySettingsError, timezoneOptions } from './helpers'
import { SettingsSection, ToggleRow, selectClass } from './parts'

const schema = z.object({
  nickname: z.string().trim().max(60, 'Up to 60 characters.'),
  relationship_start_date: z.string().superRefine((v, ctx) => {
    const problem = futureDateError(v)
    if (problem) ctx.addIssue({ code: 'custom', message: problem })
  }),
  anniversary_date: z.string(),
  timezone: z.string().min(1, 'Choose a timezone.'),
})
type Form = z.infer<typeof schema>

function useCoupleUpdate(successMessage?: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (patch: CoupleDetailsPatch) => updateCoupleDetails(patch),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['couple-context'] })
      if (successMessage) toast.success(successMessage)
    },
    onError: (e) => toast.error(friendlySettingsError(errorMessage(e))),
  })
}

function DetailsForm() {
  const { couple } = useCouple()
  const update = useCoupleUpdate('Relationship details saved')
  const options = timezoneOptions(TIMEZONES, couple?.timezone ?? browserTimezone())
  const form = useForm<Form>({
    resolver: zodResolver(schema),
    values: {
      nickname: couple?.nickname ?? '',
      relationship_start_date: couple?.relationship_start_date ?? '',
      anniversary_date: couple?.anniversary_date ?? '',
      timezone: couple?.timezone ?? browserTimezone(),
    },
  })
  const { register, handleSubmit, formState } = form
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={handleSubmit((v) =>
        update.mutate({
          nickname: v.nickname || null,
          relationship_start_date: v.relationship_start_date || null,
          anniversary_date: v.anniversary_date || null,
          timezone: v.timezone,
        }),
      )}
    >
      <Field label="Couple nickname" htmlFor="nickname" error={formState.errors.nickname?.message} hint="Something only the two of you use, like “Team Us”.">
        <Input id="nickname" maxLength={60} aria-invalid={Boolean(formState.errors.nickname)} {...register('nickname')} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Relationship start date" htmlFor="relationship_start_date" error={formState.errors.relationship_start_date?.message}>
          <Input id="relationship_start_date" type="date" aria-invalid={Boolean(formState.errors.relationship_start_date)} {...register('relationship_start_date')} />
        </Field>
        <Field label="Anniversary date" htmlFor="anniversary_date" hint="Repeats every year on your calendar.">
          <Input id="anniversary_date" type="date" {...register('anniversary_date')} />
        </Field>
      </div>
      <Field label="Timezone" htmlFor="timezone" error={formState.errors.timezone?.message} hint="Used for your daily challenge, streaks and reminders.">
        <select id="timezone" className={selectClass} {...register('timezone')}>
          {options.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </Field>
      <p className="text-xs text-muted-foreground">Saving dates also keeps the “Our relationship began” and “Our anniversary” calendar events up to date.</p>
      <Button type="submit" variant="gradient" loading={update.isPending}>
        Save details
      </Button>
    </form>
  )
}

function CouplePhoto() {
  const { couple } = useCouple()
  const { user } = useAuth()
  const url = useSignedUrl('couple-media', couple?.photo_path).data
  const inputRef = useRef<HTMLInputElement>(null)
  const update = useCoupleUpdate()
  const [busy, setBusy] = useState(false)

  async function onFile(file: File | undefined) {
    if (!file || !couple || !user) return
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image.')
      return
    }
    const problem = validateMediaFile(file)
    if (problem) {
      toast.error(problem)
      return
    }
    setBusy(true)
    try {
      // update_couple_details only accepts a path inside this couple's folder, which uploadCoupleMedia produces.
      const media = await uploadCoupleMedia(file, { coupleId: couple.id, userId: user.id })
      await update.mutateAsync({ photo_path: media.path })
      toast.success('Couple photo updated')
    } catch (e) {
      toast.error(friendlySettingsError(errorMessage(e)))
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-brand-blush to-brand-lavender">
        {url ? <img src={url} alt="Your couple" className="h-full w-full object-cover" /> : <Heart className="h-8 w-8 text-brand-burgundy" aria-hidden />}
      </div>
      <div className="space-y-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="sr-only"
          aria-label="Choose couple photo"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" loading={busy} onClick={() => inputRef.current?.click()}>
            <Camera /> {couple?.photo_path ? 'Change photo' : 'Upload photo'}
          </Button>
          {couple?.photo_path && (
            <Button type="button" variant="ghost" disabled={busy || update.isPending} onClick={() => update.mutate({ photo_path: null }, { onSuccess: () => toast.success('Couple photo removed') })}>
              <Trash2 /> Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Stored privately; only the two of you can see it.</p>
      </div>
    </div>
  )
}

function SurpriseGifts() {
  const { couple } = useCouple()
  const update = useCoupleUpdate()
  if (!couple) return null
  return (
    <ToggleRow
      id="surprise-gifts"
      label="Surprise-gifts protection"
      description="Keeps gift claims on wishlist items hidden from the person who owns the wishlist, so surprises stay surprises."
      checked={couple.surprise_gifts}
      disabled={update.isPending}
      onCheckedChange={(v) => update.mutate({ surprise_gifts: v }, { onSuccess: () => toast.success(v ? 'Surprises protected' : 'Gift claims are now visible') })}
    />
  )
}

function CoupleCode() {
  const { couple } = useCouple()
  if (!couple) return null
  const code = couple.code

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      toast.success('Couple code copied')
    } catch {
      toast.error('Could not copy. Select the code and copy it manually.')
    }
  }
  async function share() {
    const text = `Join me on True Lover — my couple code is ${code}`
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'True Lover', text })
      } catch {
        // Dismissed by the user.
      }
    } else {
      await copy()
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="rounded-2xl bg-white p-3 shadow-soft" role="img" aria-label={`QR code for couple code ${code}`}>
        <QRCodeSVG value={code} size={120} level="M" fgColor="#4a1030" bgColor="#ffffff" />
      </div>
      <div className="space-y-2">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">Your couple code</p>
        <p className="select-all font-mono text-2xl font-semibold tracking-widest" aria-label={`Couple code ${code.split('').join(' ')}`}>
          {code}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
            <Copy /> Copy
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void share()}>
            <Share2 /> Share
          </Button>
        </div>
        <p className="max-w-xs text-xs text-muted-foreground">
          {couple.status === 'pending' ? 'Share this with your partner so they can join.' : 'Your space is connected, so this code can no longer be used to join.'}
        </p>
      </div>
    </div>
  )
}

function Summary() {
  const { points, streak, level } = useCouple()
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border bg-background/40 p-4">
        <p className="text-xs text-muted-foreground">Level {level.level}</p>
        <p className="font-display text-lg font-semibold">{level.name}</p>
        <Progress className="mt-2" value={level.progress} aria-label={`Progress to next level: ${level.progress}%`} />
        <p className="mt-1 text-xs text-muted-foreground">
          {level.next ? `${formatPoints(Math.max(0, level.next - (points?.lifetime_earned ?? 0)))} points to next level` : 'Top level reached'}
        </p>
      </div>
      <div className="rounded-xl border bg-background/40 p-4">
        <p className="text-xs text-muted-foreground">Love Points</p>
        <p className="font-display text-lg font-semibold">{formatPoints(points?.balance ?? 0)}</p>
        <p className="mt-1 text-xs text-muted-foreground">{formatPoints(points?.lifetime_earned ?? 0)} earned in total</p>
      </div>
      <div className="rounded-xl border bg-background/40 p-4">
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Flame className="h-3.5 w-3.5" aria-hidden /> Streak
        </p>
        <p className="font-display text-lg font-semibold">{streak?.current_streak ?? 0} days</p>
        <p className="mt-1 text-xs text-muted-foreground">Longest: {streak?.longest_streak ?? 0} days</p>
      </div>
    </div>
  )
}

export function RelationshipTab() {
  const { couple } = useCouple()
  if (!couple) {
    return <EmptyState title="No couple yet" description="Connect with your partner to manage your shared details." />
  }
  return (
    <div className="space-y-4">
      <SettingsSection title="Your progress" description="A snapshot of your life together.">
        <Summary />
      </SettingsSection>
      <SettingsSection title="Couple details" description="Shared with your partner. Either of you can edit them.">
        <CouplePhoto />
        <DetailsForm />
        <SurpriseGifts />
      </SettingsSection>
      <SettingsSection title="Couple code" description="The private code that connects the two of you.">
        <CoupleCode />
      </SettingsSection>
    </div>
  )
}
