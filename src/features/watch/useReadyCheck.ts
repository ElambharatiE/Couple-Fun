import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { canStartCountdown, countdownPhase, INITIAL_READY_STATE, parseReadyMessage, readyReducer, READY_EVENT, type CountdownPhase, type ReadyMessage } from './readyCheck'

type Send = (event: string, payload: unknown) => void

export interface ReadyCheck {
  meReady: boolean
  partnerReady: boolean
  canStart: boolean
  phase: CountdownPhase
  setReady: (ready: boolean, send: Send) => void
  start: (send: Send) => void
  cancel: (send: Send) => void
  handleEvent: (event: string, payload: unknown) => void
}

/** Ephemeral "ready check + countdown" over broadcast. `onGo` fires once when the countdown reaches zero. */
export function useReadyCheck(onGo: (startedByMe: boolean) => void): ReadyCheck {
  const [state, dispatch] = useReducer(readyReducer, INITIAL_READY_STATE)
  const [now, setNow] = useState(() => Date.now())
  const onGoRef = useRef(onGo)
  const firedRef = useRef(false)

  useEffect(() => {
    onGoRef.current = onGo
  })

  useEffect(() => {
    if (state.endsAtMs === null) return
    const id = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(id)
  }, [state.endsAtMs])

  const phase = countdownPhase(state, now)

  useEffect(() => {
    if (phase.phase === 'go' && !firedRef.current) {
      firedRef.current = true
      onGoRef.current(state.startedByMe)
    } else if (phase.phase === 'done') {
      firedRef.current = false
      dispatch({ type: 'reset' })
    } else if (phase.phase === 'idle') {
      firedRef.current = false
    }
  }, [phase.phase, state.startedByMe])

  const sendMessage = (send: Send, message: ReadyMessage) => send(READY_EVENT, message)

  const setReady = useCallback((ready: boolean, send: Send) => {
    dispatch({ type: 'local-ready', ready })
    sendMessage(send, { type: 'ready', ready })
  }, [])

  const start = useCallback((send: Send) => {
    const nowMs = Date.now()
    setNow(nowMs)
    dispatch({ type: 'local-countdown', nowMs })
    sendMessage(send, { type: 'countdown', seconds: 5 })
  }, [])

  const cancel = useCallback((send: Send) => {
    dispatch({ type: 'local-cancel' })
    sendMessage(send, { type: 'cancel' })
  }, [])

  const handleEvent = useCallback((event: string, payload: unknown) => {
    if (event !== READY_EVENT) return
    const message = parseReadyMessage(payload)
    if (!message) return
    const nowMs = Date.now()
    setNow(nowMs)
    dispatch({ type: 'remote', message, nowMs })
  }, [])

  return { meReady: state.meReady, partnerReady: state.partnerReady, canStart: canStartCountdown(state), phase, setReady, start, cancel, handleEvent }
}
