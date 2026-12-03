import { describe, expect, it } from 'vitest'
import { detectRecorderSupport, isPermissionDenied, permissionMessage, pickRecorderMime } from './recorderLogic'

describe('recorder support', () => {
  it('prefers webm, then mp4, then ogg for audio', () => {
    expect(pickRecorderMime('audio', () => true)).toBe('audio/webm;codecs=opus')
    expect(pickRecorderMime('audio', (m) => m === 'audio/mp4')).toBe('audio/mp4')
    expect(pickRecorderMime('audio', (m) => m.startsWith('audio/ogg'))).toBe('audio/ogg;codecs=opus')
    expect(pickRecorderMime('audio', () => false)).toBeNull()
  })

  it('reports why recording is unavailable', () => {
    expect(detectRecorderSupport('audio', { hasMediaDevices: false, recorder: { isTypeSupported: () => true } })).toEqual({ ok: false, reason: 'no_media_devices' })
    expect(detectRecorderSupport('audio', { hasMediaDevices: true, recorder: null })).toEqual({ ok: false, reason: 'no_media_recorder' })
    expect(detectRecorderSupport('video', { hasMediaDevices: true, recorder: { isTypeSupported: () => false } })).toEqual({ ok: false, reason: 'no_mime' })
    expect(detectRecorderSupport('video', { hasMediaDevices: true, recorder: { isTypeSupported: (m) => m === 'video/mp4' } })).toEqual({ ok: true, mime: 'video/mp4' })
  })

  it('recognises permission denial', () => {
    const denied = Object.assign(new Error('x'), { name: 'NotAllowedError' })
    expect(isPermissionDenied(denied)).toBe(true)
    expect(isPermissionDenied(new Error('x'))).toBe(false)
    expect(permissionMessage(denied, 'audio')).toMatch(/blocked/)
  })
})
