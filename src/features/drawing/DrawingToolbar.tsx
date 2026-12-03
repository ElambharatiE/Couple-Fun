import { Eraser, Highlighter, Minus, PenLine, Redo2, Square, Circle, Trash2, Undo2, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Tool } from './geometry'

export const PEN_COLORS = ['#7a1f42', '#e8708f', '#f59e0b', '#16a34a', '#2563eb', '#8b5cf6', '#111827', '#ffffff'] as const
export const BG_COLORS = [
  { value: '#ffffff', label: 'White' },
  { value: '#fff8ee', label: 'Cream' },
  { value: '#fde7ee', label: 'Blush' },
  { value: '#ece4fb', label: 'Lavender' },
  { value: '#1f1b24', label: 'Midnight' },
] as const
export const BRUSH_SIZES = [3, 6, 12, 22, 36] as const

const TOOL_META: Array<{ tool: Tool; label: string; icon: LucideIcon }> = [
  { tool: 'pen', label: 'Pen', icon: PenLine },
  { tool: 'highlighter', label: 'Highlighter', icon: Highlighter },
  { tool: 'eraser', label: 'Eraser', icon: Eraser },
  { tool: 'line', label: 'Line', icon: Minus },
  { tool: 'rect', label: 'Rectangle', icon: Square },
  { tool: 'ellipse', label: 'Ellipse', icon: Circle },
]

interface Props {
  tool: Tool
  onTool: (t: Tool) => void
  color: string
  onColor: (c: string) => void
  size: number
  onSize: (s: number) => void
  background: string
  onBackground: (c: string) => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onClear: () => void
  disabled?: boolean
}

export function DrawingToolbar(p: Props) {
  return (
    <div className="space-y-3 rounded-2xl border bg-card p-3 shadow-soft" role="toolbar" aria-label="Drawing tools">
      <div className="flex flex-wrap items-center gap-1.5">
        {TOOL_META.map(({ tool, label, icon: Icon }) => (
          <Button
            key={tool}
            type="button"
            size="icon"
            variant={p.tool === tool ? 'default' : 'ghost'}
            aria-label={label}
            aria-pressed={p.tool === tool}
            title={label}
            disabled={p.disabled}
            onClick={() => p.onTool(tool)}
          >
            <Icon />
          </Button>
        ))}
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />
        <Button type="button" size="icon" variant="ghost" aria-label="Undo my last stroke" title="Undo (Ctrl+Z)" disabled={p.disabled || !p.canUndo} onClick={p.onUndo}>
          <Undo2 />
        </Button>
        <Button type="button" size="icon" variant="ghost" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={p.disabled || !p.canRedo} onClick={p.onRedo}>
          <Redo2 />
        </Button>
        <Button type="button" size="icon" variant="ghost" aria-label="Clear canvas" title="Clear canvas" disabled={p.disabled} onClick={p.onClear}>
          <Trash2 />
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Colour">
          {PEN_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour ${c}`}
              aria-pressed={p.color === c}
              disabled={p.disabled}
              onClick={() => p.onColor(c)}
              className={cn(
                'h-7 w-7 rounded-full border-2 shadow-sm transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                p.color === c ? 'scale-110 border-primary' : 'border-border',
              )}
              style={{ backgroundColor: c }}
            />
          ))}
          <label className="relative flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-border text-[10px] text-muted-foreground focus-within:ring-2 focus-within:ring-ring">
            <span aria-hidden>+</span>
            <span className="sr-only">Custom colour</span>
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#000000'}
              onChange={(e) => p.onColor(e.target.value)}
              disabled={p.disabled}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Brush size">
          {BRUSH_SIZES.map((s) => (
            <button
              key={s}
              type="button"
              aria-label={`Brush size ${s}`}
              aria-pressed={p.size === s}
              disabled={p.disabled}
              onClick={() => p.onSize(s)}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                p.size === s ? 'border-primary bg-accent' : 'border-transparent hover:bg-accent',
              )}
            >
              <span className="rounded-full bg-foreground" style={{ width: Math.max(4, s * 0.6), height: Math.max(4, s * 0.6) }} />
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Canvas background">
          {BG_COLORS.map((b) => (
            <button
              key={b.value}
              type="button"
              aria-label={`Background ${b.label}`}
              aria-pressed={p.background === b.value}
              title={`Background: ${b.label}`}
              disabled={p.disabled}
              onClick={() => p.onBackground(b.value)}
              className={cn(
                'h-7 w-7 rounded-lg border-2 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                p.background === b.value ? 'border-primary' : 'border-border',
              )}
              style={{ backgroundColor: b.value }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
