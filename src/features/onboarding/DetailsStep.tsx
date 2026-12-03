import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/controls'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/overlays'
import { useAuth } from '@/providers/AuthProvider'
import { useCouple } from '@/providers/CoupleProvider'
import { updateCoupleDetails } from '@/api/couple'
import { updateProfile } from '@/api/profile'
import { TIMEZONES, browserTimezone } from '@/lib/constants'
import { errorMessage } from '@/lib/utils'

interface Values {
  nickname: string
  startDate: string
  anniversary: string
}

export function DetailsStep() {
  const { user, refreshProfile } = useAuth()
  const { couple, refetch } = useCouple()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [timezone, setTimezone] = useState(couple?.timezone ?? browserTimezone())
  const [surprises, setSurprises] = useState(couple?.surprise_gifts ?? true)
  const [formError, setFormError] = useState<string | null>(null)
  const today = new Date().toISOString().slice(0, 10)
  const {
    register,
    handleSubmit,
    watch,
    formState: { isSubmitting },
  } = useForm<Values>({
    defaultValues: {
      nickname: couple?.nickname ?? '',
      startDate: couple?.relationship_start_date ?? '',
      anniversary: couple?.anniversary_date ?? '',
    },
  })
  const startDate = watch('startDate')

  const submit = handleSubmit(async (v) => {
    if (!user) return
    setFormError(null)
    try {
      await updateCoupleDetails({
        nickname: v.nickname.trim() || null,
        relationship_start_date: v.startDate || null,
        anniversary_date: v.anniversary || v.startDate || null,
        timezone,
        surprise_gifts: surprises,
        complete_setup: true,
      })
      await updateProfile(user.id, { onboarding_completed_at: new Date().toISOString() })
      await Promise.all([refreshProfile(), refetch()])
      await queryClient.invalidateQueries({ queryKey: ['calendar'] })
      navigate('/app', { replace: true })
    } catch (e) {
      setFormError(errorMessage(e))
    }
  })

  const zones = TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES]

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field label="Couple nickname (optional)" htmlFor="nickname" hint="What the two of you are called, e.g. “Team Us”.">
        <Input id="nickname" maxLength={60} {...register('nickname')} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Together since" htmlFor="startDate">
          <Input id="startDate" type="date" max={today} {...register('startDate')} />
        </Field>
        <Field label="Anniversary" htmlFor="anniversary" hint={startDate ? 'Defaults to your start date.' : undefined}>
          <Input id="anniversary" type="date" {...register('anniversary')} />
        </Field>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="timezone">Shared timezone</Label>
        <Select value={timezone} onValueChange={setTimezone}>
          <SelectTrigger id="timezone">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {zones.map((z) => (
              <SelectItem key={z} value={z}>
                {z}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">Used for daily challenges, streaks and On This Day.</p>
      </div>
      <div className="flex items-center justify-between gap-4 rounded-xl border p-4">
        <div>
          <Label htmlFor="surprises">Surprise gifts</Label>
          <p className="text-xs text-muted-foreground">Hide gifts you add to a private wishlist until you reveal them.</p>
        </div>
        <Switch id="surprises" checked={surprises} onCheckedChange={setSurprises} />
      </div>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <Button type="submit" variant="gradient" size="lg" className="w-full" loading={isSubmitting}>
        Enter our little world
      </Button>
    </form>
  )
}
