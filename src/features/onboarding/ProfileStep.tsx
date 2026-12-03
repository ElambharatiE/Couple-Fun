import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Camera } from 'lucide-react'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar } from '@/components/ui/controls'
import { useAuth } from '@/providers/AuthProvider'
import { useAvatarUrl } from '@/hooks/useSignedUrl'
import { MAX_AVATAR_BYTES, uploadAvatar, validateMediaFile } from '@/api/media'
import { savePrivateProfile, updateProfile } from '@/api/profile'
import { errorMessage } from '@/lib/utils'

function isoYearsAgo(years: number): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() - years)
  return d.toISOString().slice(0, 10)
}

const schema = z.object({
  displayName: z.string().trim().min(1, 'Tell us what to call you').max(60),
  dateOfBirth: z
    .string()
    .min(1, 'Date of birth is required')
    .refine((v) => v <= isoYearsAgo(13), 'You must be at least 13 to use True Lover')
    .refine((v) => v >= isoYearsAgo(120), 'Enter a valid date of birth'),
  gender: z.string().trim().max(40).optional(),
})
type Values = z.input<typeof schema>

export function ProfileStep({ onDone }: { onDone: () => void }) {
  const { user, profile, refreshProfile } = useAuth()
  const fileRef = useRef<HTMLInputElement>(null)
  const [avatarPath, setAvatarPath] = useState<string | null>(profile?.avatar_path ?? null)
  const [uploading, setUploading] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const avatarUrl = useAvatarUrl(avatarPath)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { displayName: profile?.display_name ?? '' },
  })

  async function pickAvatar(file: File | undefined) {
    if (!file || !user) return
    const problem = file.type.startsWith('image/') ? validateMediaFile(file, MAX_AVATAR_BYTES) : 'Please choose an image.'
    if (problem) return setFormError(problem)
    setUploading(true)
    setFormError(null)
    try {
      setAvatarPath(await uploadAvatar(file, user.id))
    } catch (e) {
      setFormError(errorMessage(e))
    } finally {
      setUploading(false)
    }
  }

  const submit = handleSubmit(async (values) => {
    if (!user) return
    setFormError(null)
    try {
      await savePrivateProfile(user.id, {
        date_of_birth: values.dateOfBirth,
        gender: values.gender?.trim() || null,
      })
      await updateProfile(user.id, { display_name: values.displayName.trim(), avatar_path: avatarPath })
      await refreshProfile()
      onDone()
    } catch (e) {
      setFormError(errorMessage(e))
    }
  })

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="flex items-center gap-4">
        <Avatar name={profile?.display_name} src={avatarUrl} size="xl" />
        <div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void pickAvatar(e.target.files?.[0])} aria-label="Upload profile photo" />
          <Button type="button" variant="outline" size="sm" loading={uploading} onClick={() => fileRef.current?.click()}>
            <Camera className="h-4 w-4" /> {avatarPath ? 'Change photo' : 'Add a photo'}
          </Button>
          <p className="mt-1 text-xs text-muted-foreground">Optional. Only your partner can see it.</p>
        </div>
      </div>
      <Field label="Display name" htmlFor="displayName" error={errors.displayName?.message}>
        <Input id="displayName" autoComplete="nickname" aria-invalid={!!errors.displayName} {...register('displayName')} />
      </Field>
      <Field label="Date of birth" htmlFor="dateOfBirth" error={errors.dateOfBirth?.message} hint="Private. Used to confirm age and for birthday reminders.">
        <Input id="dateOfBirth" type="date" max={isoYearsAgo(13)} autoComplete="bday" aria-invalid={!!errors.dateOfBirth} {...register('dateOfBirth')} />
      </Field>
      <Field label="Gender (optional)" htmlFor="gender" error={errors.gender?.message}>
        <Input id="gender" placeholder="However you describe yourself" {...register('gender')} />
      </Field>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <Button type="submit" variant="gradient" size="lg" className="w-full" loading={isSubmitting} disabled={uploading}>
        Continue
      </Button>
    </form>
  )
}
