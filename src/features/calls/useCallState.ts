import { useSyncExternalStore } from 'react'
import { callController } from './callController'
import type { CallSnapshot } from './callCore'

export function useCallState(): CallSnapshot {
  return useSyncExternalStore(callController.subscribe, callController.getSnapshot, callController.getSnapshot)
}
