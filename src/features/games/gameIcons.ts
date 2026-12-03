import { Brain, Flame, Gamepad2, Shuffle, Sparkles, Target, Trophy, type LucideIcon } from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  brain: Brain,
  shuffle: Shuffle,
  sparkles: Sparkles,
  flame: Flame,
  target: Target,
  trophy: Trophy,
  'gamepad-2': Gamepad2,
}

export function gameIcon(name: string): LucideIcon {
  return ICONS[name] ?? Gamepad2
}
