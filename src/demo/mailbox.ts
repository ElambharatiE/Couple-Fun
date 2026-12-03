import type { KeyValueStore } from './kv'

export type MailKind = 'signup' | 'recovery' | 'magiclink' | 'email_change' | 'sms'

/** A message the real backend would have sent (email/SMS). The demo never sends anything: it lists it here. */
export interface DemoMail {
  id: string
  kind: MailKind
  to: string
  subject: string
  /** Opening this link signs in / starts the password reset (demo only). */
  link?: string
  /** One-time code for SMS / email OTP flows. */
  code?: string
  createdAt: string
}

export const DEMO_OTP_CODE = '123456'
const KEY = 'outbox'
const MAX_MAILS = 20

export class Mailbox {
  private readonly listeners = new Set<() => void>()

  constructor(private readonly store: KeyValueStore) {}

  list(): DemoMail[] {
    try {
      const raw = this.store.get(KEY)
      return raw ? (JSON.parse(raw) as DemoMail[]) : []
    } catch {
      return []
    }
  }

  push(mail: Omit<DemoMail, 'id' | 'createdAt'>): DemoMail {
    const entry: DemoMail = { ...mail, id: crypto.randomUUID(), createdAt: new Date().toISOString() }
    this.store.set(KEY, JSON.stringify([entry, ...this.list()].slice(0, MAX_MAILS)))
    console.info(`[demo] Simulated ${mail.kind} message to ${mail.to}`, mail.link ?? mail.code ?? '')
    this.listeners.forEach((l) => l())
    return entry
  }

  clear(): void {
    this.store.remove(KEY)
    this.listeners.forEach((l) => l())
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}
