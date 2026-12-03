/** Thrown when app code uses a supabase-js feature the demo backend does not implement. */
export class DemoUnsupportedError extends Error {
  readonly feature: string

  constructor(feature: string) {
    super(`The demo backend does not support ${feature}.`)
    this.name = 'DemoUnsupportedError'
    this.feature = feature
  }
}

export interface PostgrestErrorLike {
  name: 'PostgrestError'
  message: string
  details: string | null
  hint: string | null
  code: string
}

interface PgErrorShape {
  message: string
  code?: string
  detail?: string
  hint?: string
}

function isPgError(value: unknown): value is PgErrorShape {
  return typeof value === 'object' && value !== null && typeof (value as { message?: unknown }).message === 'string'
}

export function postgrestError(message: string, code: string, details: string | null = null, hint: string | null = null): PostgrestErrorLike {
  return { name: 'PostgrestError', message, details, hint, code }
}

const PASSTHROUGH_PROPS = new Set(['then', 'toJSON', 'asymmetricMatch', 'nodeType', 'tagName', 'inspect', 'constructor', 'prototype'])

/**
 * Wraps an object so reading a method that does not exist yields a function throwing DemoUnsupportedError
 * (instead of an opaque "x is not a function"). Probes used by promises, React and test runners pass through.
 */
export function guardUnsupported<T extends object>(target: T, label: string): T {
  return new Proxy(target, {
    get(obj, prop, receiver) {
      if (prop in obj || typeof prop === 'symbol' || PASSTHROUGH_PROPS.has(prop) || prop.startsWith('_') || prop.startsWith('$')) {
        return Reflect.get(obj, prop, receiver) as unknown
      }
      return () => {
        throw new DemoUnsupportedError(`${label}.${prop}()`)
      }
    },
  })
}

/** Maps a PGlite/Postgres error to the shape PostgREST returns (`message`, `code`, `details`, `hint`). */
export function toPostgrestError(error: unknown): PostgrestErrorLike {
  if (error instanceof DemoUnsupportedError) throw error
  if (!isPgError(error)) return postgrestError(String(error), 'PGRST000')
  return postgrestError(error.message, error.code ?? 'PGRST000', error.detail ?? null, error.hint ?? null)
}

/** HTTP status PostgREST would answer with for a given SQLSTATE / PGRST code. */
export function statusForCode(code: string): number {
  if (code === 'PGRST116') return 406
  if (code.startsWith('PGRST2')) return 404
  if (code === '42501') return 403
  if (code === '23505') return 409
  if (code.startsWith('23')) return 409
  if (code.startsWith('P0')) return 400
  if (code === '42P01') return 404
  return 400
}
