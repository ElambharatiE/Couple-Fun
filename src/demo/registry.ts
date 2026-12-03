import type { DemoBackend } from './backend'

let active: DemoBackend | null = null

export function setActiveBackend(backend: DemoBackend): void {
  active = backend
}

/** The backend created by `createDemoClient()` (null until then). Used by the demo tools. */
export function getActiveBackend(): DemoBackend | null {
  return active
}
