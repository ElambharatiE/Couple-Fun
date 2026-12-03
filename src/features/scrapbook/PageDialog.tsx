import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { Label } from '@/components/ui/label'
import { cn, errorMessage } from '@/lib/utils'
import { THEMES, THEME_KEYS, isTheme, type ScrapbookTheme } from './logic'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial?: { title: string; theme: string } | null
  onSubmit: (value: { title: string; theme: ScrapbookTheme }) => Promise<void>
}

export function PageDialog({ open, onOpenChange, initial, onSubmit }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [theme, setTheme] = useState<ScrapbookTheme>(initial && isTheme(initial.theme) ? initial.theme : 'rose')
  const [busy, setBusy] = useState(false)
  const trimmed = title.trim()
  const invalid = trimmed.length === 0 || trimmed.length > 80

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (invalid) return
    setBusy(true)
    try {
      await onSubmit({ title: trimmed, theme })
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? 'Page settings' : 'New scrapbook page'}</DialogTitle>
          <DialogDescription>Give the page a name and pick a paper colour.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="page-title">Title</Label>
            <Input id="page-title" value={title} maxLength={80} autoFocus placeholder="Summer in Lisbon" onChange={(e) => setTitle(e.target.value)} aria-invalid={title !== '' && invalid} />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium leading-none">Theme</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Theme">
              {THEME_KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={theme === k}
                  onClick={() => setTheme(k)}
                  className={cn('rounded-2xl border-2 p-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', theme === k ? 'border-primary' : 'border-transparent')}
                  style={{ background: THEMES[k].paper, color: THEMES[k].ink }}
                >
                  {THEMES[k].label}
                </button>
              ))}
            </div>
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="gradient" loading={busy} disabled={invalid}>
              {initial ? 'Save' : 'Create page'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
