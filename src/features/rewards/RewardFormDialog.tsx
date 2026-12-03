import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { Field } from '@/components/common/common'
import { errorMessage } from '@/lib/utils'
import type { RewardInput, RewardRow } from '@/api/rewards'
import { parseRewardForm, rewardFailure } from './rewardLogic'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Reward being edited, or null to create a new one. */
  reward: RewardRow | null
  onSave: (value: RewardInput) => Promise<void>
}

export function RewardFormDialog({ open, onOpenChange, reward, onSave }: Props) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [points, setPoints] = useState('')
  const [imageUrl, setImageUrl] = useState('')
  const [errors, setErrors] = useState<Partial<Record<'name' | 'description' | 'points_required' | 'image_url', string>>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setName(reward?.name ?? '')
    setDescription(reward?.description ?? '')
    setPoints(reward ? String(reward.points_required) : '')
    setImageUrl(reward?.image_url ?? '')
    setErrors({})
  }, [open, reward])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const parsed = parseRewardForm({ name, description, points, imageUrl })
    if (!parsed.ok) {
      setErrors(parsed.errors)
      return
    }
    setBusy(true)
    try {
      await onSave(parsed.value)
      onOpenChange(false)
    } catch (err) {
      toast.error(rewardFailure(err, errorMessage))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{reward ? 'Edit reward' : 'Create a reward'}</DialogTitle>
            <DialogDescription>Something sweet your partner can redeem with Love Points.</DialogDescription>
          </DialogHeader>
          <Field label="Name" htmlFor="reward-name" error={errors.name}>
            <Input id="reward-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Breakfast in bed" aria-invalid={Boolean(errors.name)} />
          </Field>
          <Field label="Description (optional)" htmlFor="reward-desc" error={errors.description}>
            <Textarea id="reward-desc" value={description} maxLength={500} rows={3} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <Field label="Points required" htmlFor="reward-points" error={errors.points_required}>
            <Input id="reward-points" inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="50" aria-invalid={Boolean(errors.points_required)} />
          </Field>
          <Field label="Image link (optional)" htmlFor="reward-image" error={errors.image_url} hint="Must start with https://">
            <Input id="reward-image" type="url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…" aria-invalid={Boolean(errors.image_url)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" loading={busy}>
              {reward ? 'Save changes' : 'Create reward'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
