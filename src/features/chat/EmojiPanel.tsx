import { useState } from 'react'
import { cn } from '@/lib/utils'

const GROUPS: { id: string; label: string; icon: string; emojis: string[] }[] = [
  {
    id: 'smileys',
    label: 'Smileys',
    icon: '😊',
    emojis: '😀 😃 😄 😁 😆 😅 😂 🤣 🥲 ☺️ 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 😏 😒 🙄 😬 😮‍💨 😴 🤤 😪 😷 🤒 🥵 🥶 🥴 😵‍💫 🤯 🥳 😎 🤓 🥺 😢 😭 😤 😡 😱 😳 🫠 🫶'.split(' '),
  },
  {
    id: 'love',
    label: 'Love',
    icon: '❤️',
    emojis: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 💌 💋 😍 🥰 😘 🫶 🤟 🌹 🌷 💐 🎁 💍 🥂 🍫 🧸 🌙 ⭐ ✨ 🔥 💫 🌈'.split(' '),
  },
  {
    id: 'gestures',
    label: 'Gestures',
    icon: '👍',
    emojis: '👍 👎 👌 ✌️ 🤞 🤙 👏 🙌 🫶 🙏 🤝 💪 🫂 👋 🤚 ✋ 🖐️ 👀 🧠 🫡 🤷 🤦 💃 🕺 🙈 🙉 🙊'.split(' '),
  },
  {
    id: 'fun',
    label: 'Fun',
    icon: '🎉',
    emojis: '🎉 🎊 🎈 🎂 🍕 🍔 🍟 🍿 🍷 🍺 ☕ 🍰 🍓 🍑 🌮 🍣 🎬 🎵 🎧 🎮 ⚽ 🏖️ 🌅 ✈️ 🚗 🏡 🌍 📸 🐶 🐱 🐻 🦋 🌸 🌻 🌴 ☀️ 🌧️ ❄️'.split(' '),
  },
]

export function EmojiPanel({ onPick }: { onPick: (emoji: string) => void }) {
  const [group, setGroup] = useState(GROUPS[0].id)
  const active = GROUPS.find((g) => g.id === group) ?? GROUPS[0]
  return (
    <div className="animate-fade-in border-t bg-card/80 px-3 py-2" role="group" aria-label="Emoji picker">
      <div className="mb-1 flex gap-1" role="tablist" aria-label="Emoji categories">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={g.id === group}
            aria-label={g.label}
            onClick={() => setGroup(g.id)}
            className={cn('h-8 w-8 rounded-full text-lg transition', g.id === group ? 'bg-accent' : 'opacity-70 hover:bg-accent/60')}
          >
            {g.icon}
          </button>
        ))}
      </div>
      <div className="grid max-h-36 grid-cols-8 gap-0.5 overflow-y-auto sm:grid-cols-10" role="tabpanel" aria-label={active.label}>
        {active.emojis.map((e, i) => (
          <button key={`${e}-${i}`} type="button" onClick={() => onPick(e)} aria-label={`Insert ${e}`} className="flex h-9 items-center justify-center rounded-lg text-xl transition hover:bg-accent">
            {e}
          </button>
        ))}
      </div>
    </div>
  )
}
