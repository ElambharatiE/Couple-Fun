import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Camera, Check, Loader2, Trash2, X } from 'lucide-react'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Avatar } from '@/components/ui/controls'
import { useAuth } from '@/providers/AuthProvider'
import { useAvatarUrl } from '@/hooks/useSignedUrl'
import { fetchPrivateProfile, savePrivateProfile } from '@/api/profile'
import { isUsernameAvailable } from '@/api/auth'
import { uploadAvatar } from '@/api/media'
import { removeAvatarFile } from '@/api/settings'
import { errorMessage } from '@/lib/utils'
import { format, subYears } from 'date-fns'
import { dateOfBirthError, friendlySettingsError, MAX_AGE_YEARS, MIN_AGE_YEARS, PHONE_PATTERN, USERNAME_PATTERN } from './helpers'
import { SettingsSection, useDebouncedValue, useProfileMutation } from './parts'

const profileSchema = z.object({
  display_name: z.string().trim().min(1, 'Enter a display name.').max(60, 'Display names can be up to 60 characters.'),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(USERNAME_PATTERN, 'Use 3–24 characters: lowercase letters, numbers, underscores or dots.'),
})
type ProfileForm = z.infer<typeof profileSchema>

const privateSchema = z.object({
  date_of_birth: z.string().superRefine((v, ctx) => {
    const problem = dateOfBirthError(v)
    if (problem) ctx.addIssue({ code: 'custom', message: problem })
  }),
  gender: z.string().trim().max(40, 'Up to 40 characters.'),
  phone: z.string().trim().refine((v) => v === '' || PHONE_PATTERN.test(v), 'Use 6–20 digits, spaces, + ( ) or -.'),
  relationship_info: z.string().trim().max(280, 'Up to 280 characters.'),
})
type PrivateForm = z.infer<typeof privateSchema>

function AvatarSection() {
  const { user, profile } = useAuth()
  const avatarUrl = useAvatarUrl(profile?.avatar_path)
  const inputRef = useRef<HTMLInputElement>(null)
  const save = useProfileMutation()
  const [busy, setBusy] = useState(false)

  async function onFile(file: File | undefined) {
    if (!file || !user) return
    setBusy(true)
    const previous = profile?.avatar_path
    try {
      const path = await uploadAvatar(file, user.id)
      await save.mutateAsync({ avatar_path: path })
      await removeAvatarFile(previous)
      toast.success('Profile photo updated')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function onRemove() {
    const previous = profile?.avatar_path
    setBusy(true)
    try {
      await save.mutateAsync({ avatar_path: null })
      await removeAvatarFile(previous)
      toast.success('Profile photo removed')
    } catch {
      // useProfileMutation already showed the error.
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={profile?.display_name} src={avatarUrl} size="xl" />
      <div className="space-y-2">
        <input
          ref={inputRef}
          id="avatar-file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label="Choose profile photo"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" loading={busy} onClick={() => inputRef.current?.click()}>
            <Camera /> {profile?.avatar_path ? 'Change photo' : 'Upload photo'}
          </Button>
          {profile?.avatar_path && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void onRemove()}>
              <Trash2 /> Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">JPG, PNG or WebP, up to 5 MB. Only you and your partner can see it.</p>
      </div>
    </div>
  )
}

function ProfileDetailsForm() {
  const { user, profile } = useAuth()
  const save = useProfileMutation({ successMessage: 'Profile saved' })
  const form = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    values: { display_name: profile?.display_name ?? '', username: profile?.username ?? '' },
  })
  const { register, handleSubmit, watch, formState } = form
  const typed = watch('username').trim().toLowerCase()
  const debounced = useDebouncedValue(typed, 400)
  const changed = typed !== (profile?.username ?? '').toLowerCase()
  const formatOk = USERNAME_PATTERN.test(typed)

  const availability = useQuery({
    queryKey: ['username-available', debounced],
    queryFn: () => isUsernameAvailable(debounced),
    enabled: changed && USERNAME_PATTERN.test(debounced) && debounced === typed,
    staleTime: 10_000,
  })
  const checking = changed && formatOk && (debounced !== typed || availability.isFetching)
  const taken = changed && formatOk && debounced === typed && availability.data === false
  const available = changed && formatOk && debounced === typed && availability.data === true

  async function onSubmit(values: ProfileForm) {
    if (!user || taken || checking) return
    const patch: { display_name?: string; username?: string } = {}
    if (values.display_name !== profile?.display_name) patch.display_name = values.display_name
    if (changed) patch.username = values.username
    if (Object.keys(patch).length === 0) return
    await save.mutateAsync(patch).catch(() => undefined)
  }

  const usernameError = formState.errors.username?.message ?? (taken ? 'That username is already taken.' : undefined)

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <Field label="Display name" htmlFor="display_name" error={formState.errors.display_name?.message}>
        <Input id="display_name" autoComplete="nickname" maxLength={60} aria-invalid={Boolean(formState.errors.display_name)} {...register('display_name')} />
      </Field>
      <Field label="Username" htmlFor="username" error={usernameError} hint="Lowercase letters, numbers, underscores and dots.">
        <div className="relative">
          <Input
            id="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={24}
            aria-invalid={Boolean(usernameError)}
            aria-describedby={usernameError ? 'username-error' : 'username-status'}
            className="pr-10"
            {...register('username')}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" aria-hidden>
            {checking && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            {available && <Check className="h-4 w-4 text-success" />}
            {taken && <X className="h-4 w-4 text-destructive" />}
          </span>
        </div>
        <p id="username-status" className="sr-only" aria-live="polite">
          {checking ? 'Checking availability' : available ? 'Username available' : ''}
        </p>
        {available && <p className="text-xs text-success">@{typed} is available.</p>}
      </Field>
      <Button type="submit" variant="gradient" loading={save.isPending} disabled={taken || checking}>
        Save profile
      </Button>
    </form>
  )
}

function PrivateDetailsForm() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['profile-private', user?.id],
    queryFn: () => fetchPrivateProfile(user?.id as string),
    enabled: Boolean(user),
  })
  const form = useForm<PrivateForm>({
    resolver: zodResolver(privateSchema),
    values: {
      date_of_birth: query.data?.date_of_birth ?? '',
      gender: query.data?.gender ?? '',
      phone: query.data?.phone ?? '',
      relationship_info: query.data?.relationship_info ?? '',
    },
  })
  const { register, handleSubmit, setError, formState } = form
  const save = useMutation({
    mutationFn: (v: PrivateForm) =>
      savePrivateProfile(user?.id as string, {
        date_of_birth: v.date_of_birth || null,
        gender: v.gender || null,
        phone: v.phone || null,
        relationship_info: v.relationship_info || null,
      }),
    onSuccess: (row) => {
      queryClient.setQueryData(['profile-private', user?.id], row)
      toast.success('Private details saved')
    },
    onError: (e) => {
      const message = friendlySettingsError(errorMessage(e))
      if (/years old|date of birth/i.test(message)) setError('date_of_birth', { message })
      else toast.error(message)
    },
  })

  const today = new Date()
  const maxDob = format(subYears(today, MIN_AGE_YEARS), 'yyyy-MM-dd')
  const minDob = format(subYears(today, MAX_AGE_YEARS), 'yyyy-MM-dd')

  if (query.isLoading) return <p className="text-sm text-muted-foreground" role="status">Loading your private details…</p>
  if (query.error) return <p role="alert" className="text-sm text-destructive">{errorMessage(query.error)}</p>

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(v))} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date of birth" htmlFor="date_of_birth" error={formState.errors.date_of_birth?.message} hint={`You must be at least ${MIN_AGE_YEARS}.`}>
          <Input id="date_of_birth" type="date" min={minDob} max={maxDob} autoComplete="bday" aria-invalid={Boolean(formState.errors.date_of_birth)} {...register('date_of_birth')} />
        </Field>
        <Field label="Gender" htmlFor="gender" error={formState.errors.gender?.message} hint="Optional. Write it however you like.">
          <Input id="gender" maxLength={40} aria-invalid={Boolean(formState.errors.gender)} {...register('gender')} />
        </Field>
        <Field label="Phone" htmlFor="phone" error={formState.errors.phone?.message} hint="Optional. Not used for sign-in.">
          <Input id="phone" type="tel" autoComplete="tel" inputMode="tel" aria-invalid={Boolean(formState.errors.phone)} {...register('phone')} />
        </Field>
      </div>
      <Field label="About your relationship" htmlFor="relationship_info" error={formState.errors.relationship_info?.message} hint="Optional, up to 280 characters.">
        <Textarea id="relationship_info" maxLength={280} aria-invalid={Boolean(formState.errors.relationship_info)} {...register('relationship_info')} />
      </Field>
      <Button type="submit" variant="gradient" loading={save.isPending}>
        Save private details
      </Button>
    </form>
  )
}

export function ProfileTab() {
  const { profile } = useAuth()
  if (!profile) return null
  return (
    <div className="space-y-4">
      <SettingsSection title="Your profile" description="How you appear to your partner.">
        <AvatarSection />
        <ProfileDetailsForm />
      </SettingsSection>
      <SettingsSection
        title="Private details"
        description={
          <>
            Stored separately from your public profile. Your partner can only see these if you choose <strong>Full profile</strong> under Privacy
            (currently: {profile.profile_visibility === 'partner_full' ? 'Full profile' : 'Basic profile'}). Nobody else can read them.
          </>
        }
      >
        <PrivateDetailsForm />
      </SettingsSection>
    </div>
  )
}
