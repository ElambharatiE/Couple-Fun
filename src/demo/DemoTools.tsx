import { useCallback, useEffect, useState } from 'react'
import type { DemoAccount, DemoBackend } from './backend'
import type { DemoMail } from './mailbox'
import { getActiveBackend } from './registry'

const panelButton =
  'rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs font-medium text-neutral-800 hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700'

interface PanelState {
  accounts: DemoAccount[]
  currentId: string | null
  mails: DemoMail[]
  persistent: boolean
}

function usePanelState(backend: DemoBackend): PanelState {
  const [state, setState] = useState<PanelState>({ accounts: [], currentId: null, mails: backend.mailbox.list(), persistent: true })

  const refresh = useCallback(async () => {
    const [accounts, persistent] = await Promise.all([backend.listAccounts(), backend.isPersistent()])
    setState({ accounts, currentId: backend.auth.currentUserId(), mails: backend.mailbox.list(), persistent })
  }, [backend])

  useEffect(() => {
    void refresh()
    const unsubscribeMail = backend.mailbox.subscribe(() => void refresh())
    const { data } = backend.auth.onAuthStateChange(() => void refresh())
    return () => {
      unsubscribeMail()
      data.subscription.unsubscribe()
    }
  }, [backend, refresh])

  return state
}

/** Small always-visible marker that the app is running without a real backend. */
export function DemoBadge({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Demo mode: open demo tools"
      className="rounded-full bg-amber-400 px-2.5 py-1 text-[10px] font-bold tracking-widest text-amber-950 shadow-md ring-1 ring-amber-600/40 hover:bg-amber-300"
    >
      DEMO
    </button>
  )
}

function Panel({ backend, onClose }: { backend: DemoBackend; onClose: () => void }) {
  const { accounts, currentId, mails, persistent } = usePanelState(backend)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const run = async (action: () => Promise<string | void>) => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await action()
      if (result) setMessage(result)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const ordered = [...accounts].sort((a, b) => Number(/^(alex|sam)@demo\.test$/.test(b.email)) - Number(/^(alex|sam)@demo\.test$/.test(a.email)))

  return (
    <div
      role="dialog"
      aria-label="Demo tools"
      className="w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-neutral-200 bg-white p-3 text-xs text-neutral-800 shadow-xl dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <div className="mb-2 flex items-center justify-between">
        <strong className="text-sm">Demo tools</strong>
        <button type="button" className={panelButton} onClick={onClose}>
          Close
        </button>
      </div>
      <p className="mb-3 text-neutral-600 dark:text-neutral-300">
        No real backend: data lives in this browser{persistent ? '' : ' tab only (another tab holds the stored data)'}. Emails and SMS are not sent, AI is
        off.
      </p>

      <section className="mb-3">
        <h3 className="mb-1 font-semibold">Sign in as</h3>
        <ul className="space-y-1">
          {ordered.map((account) => (
            <li key={account.id} className="flex items-center justify-between gap-2">
              <span className="truncate">
                {account.displayName} <span className="text-neutral-500">{account.email}</span>
              </span>
              <button
                type="button"
                className={panelButton}
                disabled={busy || account.id === currentId}
                onClick={() => void run(() => backend.switchUser(account.id))}
              >
                {account.id === currentId ? 'Current' : 'Switch'}
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-neutral-500">Password for demo accounts: demo-password</p>
      </section>

      <section className="mb-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={panelButton}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const pair = await backend.seedPair()
              return `Created ${pair.a.email} and ${pair.b.email} (password demo-password), connected.`
            })
          }
        >
          Seed two connected users
        </button>
        <button
          type="button"
          className={panelButton}
          disabled={busy}
          onClick={() => {
            if (window.confirm('Erase all demo data in this browser and start over?')) void run(() => backend.reset())
          }}
        >
          Reset demo data
        </button>
      </section>

      <section>
        <h3 className="mb-1 font-semibold">Simulated inbox</h3>
        {mails.length === 0 ? (
          <p className="text-neutral-500">Nothing yet. Sign-up, password-reset and code messages appear here.</p>
        ) : (
          <ul className="max-h-40 space-y-1 overflow-auto">
            {mails.map((mail) => (
              <li key={mail.id} className="rounded border border-neutral-200 p-1.5 dark:border-neutral-700">
                <div className="font-medium">{mail.subject}</div>
                <div className="text-neutral-500">To {mail.to}</div>
                {mail.link ? (
                  <a className="text-blue-600 underline dark:text-blue-400" href={mail.link}>
                    Open link
                  </a>
                ) : null}
                {mail.code ? <span>Code: {mail.code}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {message ? <p className="mt-2 text-neutral-700 dark:text-neutral-200">{message}</p> : null}
    </div>
  )
}

/** Floating DEMO badge that opens the demo tools panel. Mount once near the app root (only in demo mode). */
export function DemoTools() {
  const [open, setOpen] = useState(false)
  const backend = getActiveBackend()
  if (!backend) return null
  return (
    <div className="fixed bottom-3 left-3 z-[1000] flex flex-col items-start gap-2">
      {open ? <Panel backend={backend} onClose={() => setOpen(false)} /> : null}
      {open ? null : <DemoBadge onClick={() => setOpen(true)} />}
    </div>
  )
}
