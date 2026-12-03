import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/controls'
import { useAuth } from '@/providers/AuthProvider'
import { updateProfile, type ProfilePatch } from '@/api/profile'
import { cn, errorMessage } from '@/lib/utils'
import type { ProfilesRow } from '@/types/database'
import { friendlySettingsError } from './helpers'

export function SettingsSection({
  title,
  description,
  children,
  tone = 'default',
  className,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
  tone?: 'default' | 'danger'
  className?: string
}) {
  return (
    <Card className={cn(tone === 'danger' && 'border-destructive/40', className)}>
      <CardHeader>
        <CardTitle className={cn(tone === 'danger' && 'text-destructive')}>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  )
}

export function ToggleRow({
  id,
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  id: string
  label: string
  description: string
  checked: boolean
  onCheckedChange: (value: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border bg-background/40 p-3.5">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <p id={`${id}-desc`} className="mt-0.5 text-xs text-muted-foreground">
          {description}
        </p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} aria-describedby={`${id}-desc`} />
    </div>
  )
}

export const selectClass =
  'flex h-11 w-full rounded-xl border border-input bg-card/70 px-4 text-sm shadow-sm focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive'

/** Persists a profile patch with an optimistic update of the shared ['profile', userId] cache. */
export function useProfileMutation(options?: { successMessage?: string }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const key = ['profile', user?.id]
  return useMutation({
    mutationFn: (patch: ProfilePatch) => updateProfile(user?.id as string, patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<ProfilesRow | null>(key)
      if (previous) queryClient.setQueryData<ProfilesRow>(key, { ...previous, ...patch } as ProfilesRow)
      return { previous }
    },
    onError: (error, _patch, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(key, ctx.previous)
      toast.error(friendlySettingsError(errorMessage(error)))
    },
    onSuccess: (row) => {
      queryClient.setQueryData(key, row)
      if (options?.successMessage) toast.success(options.successMessage)
    },
  })
}

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(id)
  }, [value, delayMs])
  return debounced
}
