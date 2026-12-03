import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import type { WishlistInput } from '@/api/wishlist'
import { Field } from '@/components/common/common'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/overlays'
import { errorMessage } from '@/lib/utils'
import { useWishlistMutations } from './hooks'
import { CURRENCIES, OCCASIONS, PRIORITIES, parsePrice, type WishlistItem } from './logic'
import { wishlistSchema, type WishlistFormValues } from './schema'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  item?: WishlistItem | null
}

export function WishlistFormDialog({ open, onOpenChange, item }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{item ? 'Edit wish' : 'Add a wish'}</DialogTitle>
          <DialogDescription>Shared wishes can be seen (and secretly claimed) by your partner. Private wishes are just for you.</DialogDescription>
        </DialogHeader>
        <WishForm item={item ?? null} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function WishForm({ item, onDone }: { item: WishlistItem | null; onDone: () => void }) {
  const { create, update } = useWishlistMutations()
  const form = useForm<WishlistFormValues>({
    resolver: zodResolver(wishlistSchema),
    defaultValues: {
      name: item?.name ?? '',
      image_url: item?.image_url ?? '',
      link_url: item?.link_url ?? '',
      price: item?.price !== null && item?.price !== undefined ? String(item.price) : '',
      currency: (CURRENCIES as readonly string[]).includes(item?.currency ?? '') ? (item?.currency as WishlistFormValues['currency']) : 'USD',
      priority: String(item?.priority ?? 2) as WishlistFormValues['priority'],
      notes: item?.notes ?? '',
      occasion: (OCCASIONS.find((o) => o.value === item?.occasion)?.value ?? 'just_because') as WishlistFormValues['occasion'],
      visibility: item?.visibility === 'private' ? 'private' : 'shared',
    },
  })
  const { register, handleSubmit, watch, setValue, formState } = form
  const currency = watch('currency')
  const priority = watch('priority')
  const occasion = watch('occasion')
  const visibility = watch('visibility')

  const onSubmit = handleSubmit(async (v) => {
    const input: WishlistInput = {
      name: v.name,
      image_url: v.image_url || null,
      link_url: v.link_url || null,
      price: parsePrice(v.price),
      currency: v.currency,
      priority: Number(v.priority),
      notes: v.notes || null,
      occasion: v.occasion,
      visibility: v.visibility,
    }
    try {
      if (item) await update.mutateAsync({ id: item.id, input })
      else await create.mutateAsync(input)
      toast.success(item ? 'Wish updated' : 'Added to your wishlist 🎁')
      onDone()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  })

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label="What do you wish for?" htmlFor="wish-name" error={formState.errors.name?.message}>
        <Input id="wish-name" maxLength={120} placeholder="Cozy weighted blanket" aria-invalid={Boolean(formState.errors.name)} {...register('name')} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
        <Field label="Price (optional)" htmlFor="wish-price" error={formState.errors.price?.message}>
          <Input id="wish-price" inputMode="decimal" placeholder="49.99" {...register('price')} />
        </Field>
        <Field label="Currency" htmlFor="wish-currency">
          <Select value={currency} onValueChange={(c) => setValue('currency', c as WishlistFormValues['currency'], { shouldDirty: true })}>
            <SelectTrigger id="wish-currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Priority" htmlFor="wish-priority">
          <Select value={priority} onValueChange={(p) => setValue('priority', p as WishlistFormValues['priority'], { shouldDirty: true })}>
            <SelectTrigger id="wish-priority">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((p) => (
                <SelectItem key={p.value} value={String(p.value)}>
                  {p.emoji} {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Occasion" htmlFor="wish-occasion">
          <Select value={occasion} onValueChange={(o) => setValue('occasion', o as WishlistFormValues['occasion'], { shouldDirty: true })}>
            <SelectTrigger id="wish-occasion">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OCCASIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.emoji} {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field label="Link (optional)" htmlFor="wish-link" error={formState.errors.link_url?.message}>
        <Input id="wish-link" type="url" inputMode="url" placeholder="https://shop.example.com/item" {...register('link_url')} />
      </Field>
      <Field label="Image URL (optional)" htmlFor="wish-image" error={formState.errors.image_url?.message} hint="Must be an https:// link to a picture.">
        <Input id="wish-image" type="url" inputMode="url" placeholder="https://…/photo.jpg" {...register('image_url')} />
      </Field>
      <Field label="Notes (optional)" htmlFor="wish-notes" error={formState.errors.notes?.message}>
        <Textarea id="wish-notes" rows={3} maxLength={500} placeholder="Size, colour, where to get it…" {...register('notes')} />
      </Field>

      <Field label="Who can see it?" htmlFor="wish-visibility">
        <Select value={visibility} onValueChange={(v) => setValue('visibility', v === 'private' ? 'private' : 'shared', { shouldDirty: true })}>
          <SelectTrigger id="wish-visibility">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="shared">Shared — my partner can see and claim it</SelectItem>
            <SelectItem value="private">Private — only me</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" variant="gradient" loading={create.isPending || update.isPending}>
          {item ? 'Save changes' : 'Add wish'}
        </Button>
      </DialogFooter>
    </form>
  )
}
