import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js'
import type { DemoDatabase } from './database'
import { guardUnsupported } from './errors'
import type { KeyValueStore } from './kv'
import { DEMO_OTP_CODE, type Mailbox, type MailKind } from './mailbox'

/** Error shape of supabase-js `AuthError` (consumers read `message`, `status`, `code`). */
export class DemoAuthError extends Error {
  readonly __isAuthError = true
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code: string) {
    super(message)
    this.name = 'AuthApiError'
    this.status = status
    this.code = code
  }
}

interface UserRow {
  id: string
  email: string | null
  phone: string | null
  raw_user_meta_data: Record<string, unknown> | null
  created_at: string
  updated_at: string
  email_confirmed_at: string | null
  last_sign_in_at: string | null
}

export interface NewUser {
  id?: string
  email?: string | null
  phone?: string | null
  password?: string
  metadata?: Record<string, unknown>
}

interface LinkRecord {
  kind: MailKind
  userId?: string
  email?: string
  phone?: string
  exp: number
}

type AuthCallback = (event: AuthChangeEvent, session: Session | null) => void | Promise<void>

interface Credentials {
  email?: string
  phone?: string
  password: string
}

const SESSION_KEY = 'session'
const LINK_PREFIX = 'link:'
const LINK_TTL_MS = 60 * 60 * 1000
const MIN_PASSWORD = 6
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Salted SHA-256. Demo-only: real Supabase uses bcrypt server-side. */
export async function hashPassword(password: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`))
  return hex(digest)
}

function newSalt(): string {
  return hex(crypto.getRandomValues(new Uint8Array(16)).buffer)
}

function base64Url(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function toUser(row: UserRow): User {
  const confirmed = row.email_confirmed_at ?? row.created_at
  return {
    id: row.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: row.email ?? undefined,
    phone: row.phone ?? '',
    email_confirmed_at: confirmed,
    phone_confirmed_at: row.phone ? confirmed : undefined,
    confirmed_at: confirmed,
    last_sign_in_at: row.last_sign_in_at ?? undefined,
    app_metadata: { provider: row.email ? 'email' : 'phone', providers: [row.email ? 'email' : 'phone'] },
    user_metadata: row.raw_user_meta_data ?? {},
    identities: [],
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function toSession(user: User): Session {
  const issued = Math.floor(Date.now() / 1000)
  const expiresIn = 60 * 60 * 24 * 365
  const claims = { sub: user.id, role: 'authenticated', aud: 'authenticated', email: user.email, iat: issued, exp: issued + expiresIn }
  return {
    access_token: `${base64Url({ alg: 'none', typ: 'JWT' })}.${base64Url(claims)}.demo`,
    refresh_token: 'demo-refresh-token',
    token_type: 'bearer',
    expires_in: expiresIn,
    expires_at: issued + expiresIn,
    user,
  }
}

const USER_SQL = `select to_jsonb(u) as row from auth.users u`

/** Inserts an auth user (the migrations' trigger creates the profile) and its demo password hash. */
export async function createAuthUser(db: DemoDatabase, input: NewUser): Promise<User> {
  const salt = newSalt()
  const hash = input.password ? await hashPassword(input.password, salt) : null
  const row = await db.run(
    { kind: 'service' },
    async (tx) => {
      const created = await tx.query<{ row: UserRow }>(
        `with u as (
           insert into auth.users (id, email, phone, raw_user_meta_data)
           values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4::jsonb) returning *)
         select to_jsonb(u) as row from u`,
        [input.id ?? null, input.email?.toLowerCase() ?? null, input.phone ?? null, JSON.stringify(input.metadata ?? {})],
      )
      const user = created[0].row
      if (hash) await tx.query(`insert into demo.credentials (user_id, salt, hash) values ($1, $2, $3)`, [user.id, salt, hash])
      return user
    },
    { write: true },
  )
  return toUser(row)
}

interface AuthDeps {
  db: () => Promise<DemoDatabase>
  store: KeyValueStore
  mailbox: Mailbox
}

function ok<T>(data: T): { data: T; error: null } {
  return { data, error: null }
}

function fail(error: DemoAuthError): { data: { user: null; session: null }; error: DemoAuthError } {
  return { data: { user: null, session: null }, error }
}

/** In-browser stand-in for GoTrue backed by `auth.users` of the demo database. */
export class DemoAuth {
  private userId: string | null
  private session: Session | null = null
  private readonly listeners = new Map<string, AuthCallback>()
  private pendingRecovery = false
  private readonly ready: Promise<void>

  /** The supabase-js `auth` surface. */
  readonly api: object

  constructor(private readonly deps: AuthDeps) {
    this.userId = this.readStoredUserId()
    this.ready = this.initialize()
    this.api = guardUnsupported(
      {
        signUp: (c: SignUpParams) => this.signUp(c),
        signInWithPassword: (c: Credentials) => this.signInWithPassword(c),
        signInWithOtp: (c: OtpParams) => this.signInWithOtp(c),
        verifyOtp: (c: VerifyParams) => this.verifyOtp(c),
        signOut: () => this.signOut(),
        getSession: async () => {
          await this.ready
          return ok({ session: this.session })
        },
        getUser: async () => {
          await this.ready
          if (!this.session) return { data: { user: null }, error: new DemoAuthError('Auth session missing!', 400, 'session_not_found') }
          return ok({ user: this.session.user })
        },
        refreshSession: async () => {
          await this.ready
          return ok({ session: this.session, user: this.session?.user ?? null })
        },
        updateUser: (attrs: UpdateParams) => this.updateUser(attrs),
        resetPasswordForEmail: (email: string, options?: { redirectTo?: string }) => this.resetPasswordForEmail(email, options?.redirectTo),
        resend: (params: ResendParams) => this.resend(params),
        onAuthStateChange: (callback: AuthCallback) => this.onAuthStateChange(callback),
        startAutoRefresh: async () => undefined,
        stopAutoRefresh: async () => undefined,
      },
      'auth',
    )
  }

  currentUserId(): string | null {
    return this.userId
  }

  /** Passwordless sign-in used by the demo tools (user switcher). */
  async signInAsUser(userId: string): Promise<void> {
    await this.ready
    const user = await this.loadUser(`where u.id = $1`, [userId])
    if (!user) throw new DemoAuthError('Demo user not found', 400, 'user_not_found')
    await this.establish(user, 'SIGNED_IN')
  }

  /** Signs in as the account with this email and returns it (null when it does not exist). */
  async signInAsEmail(email: string): Promise<User | null> {
    await this.ready
    const user = await this.loadUser(`where lower(u.email) = lower($1)`, [email])
    if (user) await this.establish(user, 'SIGNED_IN')
    return user
  }

  async lookupEmail(email: string): Promise<User | null> {
    await this.ready
    return this.loadUser(`where lower(u.email) = lower($1)`, [email])
  }

  /** Forgets the session without firing events (used before a data reset). */
  forgetSession(): void {
    this.userId = null
    this.session = null
    this.deps.store.remove(SESSION_KEY)
  }

  /** Opens a simulated email link. Returns false when it is unknown or expired. */
  async openLink(token: string): Promise<boolean> {
    await this.ready
    const raw = this.deps.store.get(LINK_PREFIX + token)
    if (!raw) return false
    this.deps.store.remove(LINK_PREFIX + token)
    const link = JSON.parse(raw) as LinkRecord
    if (link.exp < Date.now()) return false
    const user = await this.userForLink(link)
    if (!user) return false
    await this.establish(user, 'SIGNED_IN')
    if (link.kind === 'recovery') this.emit('PASSWORD_RECOVERY')
    return true
  }

  private readStoredUserId(): string | null {
    try {
      const raw = this.deps.store.get(SESSION_KEY)
      return raw ? (JSON.parse(raw) as { userId: string }).userId : null
    } catch {
      return null
    }
  }

  private async initialize(): Promise<void> {
    await this.deps.db()
    if (this.userId) {
      const user = await this.loadUser(`where u.id = $1`, [this.userId])
      if (user) this.session = toSession(user)
      else this.forgetSession()
    }
    await this.consumeLinkFromLocation()
  }

  private async consumeLinkFromLocation(): Promise<void> {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const token = params.get('demo_token')
    if (!token) return
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    const raw = this.deps.store.get(LINK_PREFIX + token)
    if (!raw) return
    this.deps.store.remove(LINK_PREFIX + token)
    const link = JSON.parse(raw) as LinkRecord
    if (link.exp < Date.now()) return
    const user = await this.userForLink(link)
    if (!user) return
    this.userId = user.id
    this.session = toSession(user)
    this.deps.store.set(SESSION_KEY, JSON.stringify({ userId: user.id }))
    this.pendingRecovery = link.kind === 'recovery'
  }

  private async userForLink(link: LinkRecord): Promise<User | null> {
    if (link.userId) return this.loadUser(`where u.id = $1`, [link.userId])
    if (link.email) return (await this.loadUser(`where lower(u.email) = lower($1)`, [link.email])) ?? this.createFromContact(link.email, undefined)
    if (link.phone) return (await this.loadUser(`where u.phone = $1`, [link.phone])) ?? this.createFromContact(undefined, link.phone)
    return null
  }

  private async createFromContact(email: string | undefined, phone: string | undefined): Promise<User> {
    return createAuthUser(await this.deps.db(), { email, phone })
  }

  private async loadUser(where: string, params: string[]): Promise<User | null> {
    const db = await this.deps.db()
    const rows = await db.run({ kind: 'service' }, (tx) => tx.query<{ row: UserRow }>(`${USER_SQL} ${where}`, params))
    return rows[0] ? toUser(rows[0].row) : null
  }

  private async establish(user: User, event: AuthChangeEvent): Promise<Session> {
    const db = await this.deps.db()
    await db.run({ kind: 'service' }, (tx) => tx.query(`update auth.users set last_sign_in_at = now() where id = $1`, [user.id]))
    const session = toSession({ ...user, last_sign_in_at: new Date().toISOString() })
    this.userId = user.id
    this.session = session
    this.deps.store.set(SESSION_KEY, JSON.stringify({ userId: user.id }))
    this.emit(event)
    return session
  }

  private emit(event: AuthChangeEvent): void {
    for (const callback of [...this.listeners.values()]) {
      try {
        void Promise.resolve(callback(event, this.session)).catch((e: unknown) => console.error('[demo] auth listener failed', e))
      } catch (e) {
        console.error('[demo] auth listener failed', e)
      }
    }
  }

  onAuthStateChange(callback: AuthCallback) {
    const id = crypto.randomUUID()
    this.listeners.set(id, callback)
    void this.ready.then(() => {
      if (!this.listeners.has(id)) return
      void Promise.resolve(callback('INITIAL_SESSION', this.session)).catch((e: unknown) => console.error('[demo] auth listener failed', e))
      if (this.pendingRecovery) {
        this.pendingRecovery = false
        void Promise.resolve(callback('PASSWORD_RECOVERY', this.session)).catch((e: unknown) => console.error('[demo] auth listener failed', e))
      }
    })
    const subscription = { id, callback, unsubscribe: () => void this.listeners.delete(id) }
    return { data: { subscription } }
  }

  private async signUp(params: SignUpParams) {
    await this.ready
    const email = params.email?.trim().toLowerCase()
    if (email && !EMAIL_PATTERN.test(email)) return fail(new DemoAuthError(`Unable to validate email address: invalid format`, 400, 'email_address_invalid'))
    if (!email && !params.phone) return fail(new DemoAuthError('To signup, please provide your email or phone number', 400, 'validation_failed'))
    if (params.password.length < MIN_PASSWORD) {
      return fail(new DemoAuthError(`Password should be at least ${MIN_PASSWORD} characters.`, 422, 'weak_password'))
    }
    const existing = email ? await this.lookupEmail(email) : await this.loadUser(`where u.phone = $1`, [params.phone ?? ''])
    if (existing) return fail(new DemoAuthError('User already registered', 422, 'user_already_exists'))
    let user: User
    try {
      user = await createAuthUser(await this.deps.db(), {
        email,
        phone: params.phone,
        password: params.password,
        metadata: params.options?.data,
      })
    } catch (error) {
      console.error('[demo] sign-up failed', error)
      return fail(new DemoAuthError('Database error saving new user', 500, 'unexpected_failure'))
    }
    const session = await this.establish(user, 'SIGNED_IN')
    return ok({ user: session.user, session })
  }

  private async signInWithPassword(creds: Credentials) {
    await this.ready
    const db = await this.deps.db()
    const where = creds.email ? `where lower(u.email) = lower($1)` : `where u.phone = $1`
    const rows = await db.run({ kind: 'service' }, (tx) =>
      tx.query<{ row: UserRow; salt: string | null; hash: string | null }>(
        `select to_jsonb(u) as row, c.salt, c.hash from auth.users u left join demo.credentials c on c.user_id = u.id ${where}`,
        [creds.email ?? creds.phone ?? ''],
      ),
    )
    const found = rows[0]
    const valid = found?.salt && found.hash ? (await hashPassword(creds.password, found.salt)) === found.hash : false
    if (!found || !valid) return fail(new DemoAuthError('Invalid login credentials', 400, 'invalid_credentials'))
    const session = await this.establish(toUser(found.row), 'SIGNED_IN')
    return ok({ user: session.user, session })
  }

  async signOut() {
    await this.ready
    this.userId = null
    this.session = null
    this.deps.store.remove(SESSION_KEY)
    this.emit('SIGNED_OUT')
    return { error: null }
  }

  private async updateUser(attrs: UpdateParams) {
    await this.ready
    if (!this.session) return fail(new DemoAuthError('Auth session missing!', 401, 'session_not_found'))
    const userId = this.session.user.id
    const db = await this.deps.db()
    if (attrs.password !== undefined) {
      if (attrs.password.length < MIN_PASSWORD) return fail(new DemoAuthError(`Password should be at least ${MIN_PASSWORD} characters.`, 422, 'weak_password'))
      const current = await db.run({ kind: 'service' }, (tx) => tx.query<{ salt: string; hash: string }>(`select salt, hash from demo.credentials where user_id = $1`, [userId]))
      if (current[0] && (await hashPassword(attrs.password, current[0].salt)) === current[0].hash) {
        return fail(new DemoAuthError('New password should be different from the old password.', 422, 'same_password'))
      }
      const salt = newSalt()
      const hash = await hashPassword(attrs.password, salt)
      await db.run({ kind: 'service' }, (tx) =>
        tx.query(
          `insert into demo.credentials (user_id, salt, hash) values ($1, $2, $3)
           on conflict (user_id) do update set salt = excluded.salt, hash = excluded.hash`,
          [userId, salt, hash],
        ),
      )
    }
    if (attrs.email !== undefined || attrs.phone !== undefined || attrs.data !== undefined) {
      try {
        await db.run({ kind: 'service' }, (tx) =>
          tx.query(
            `update auth.users set email = coalesce($2, email), phone = coalesce($3, phone),
                    raw_user_meta_data = raw_user_meta_data || coalesce($4::jsonb, '{}'::jsonb), updated_at = now()
              where id = $1`,
            [userId, attrs.email?.toLowerCase() ?? null, attrs.phone ?? null, attrs.data ? JSON.stringify(attrs.data) : null],
          ),
        )
      } catch {
        return fail(new DemoAuthError('A user with this email address has already been registered', 422, 'email_exists'))
      }
    }
    const user = await this.loadUser(`where u.id = $1`, [userId])
    if (!user) return fail(new DemoAuthError('User not found', 404, 'user_not_found'))
    this.session = toSession(user)
    this.emit('USER_UPDATED')
    return ok({ user })
  }

  private async resetPasswordForEmail(email: string, redirectTo?: string) {
    await this.ready
    const user = await this.lookupEmail(email)
    // Like GoTrue, answer the same way whether or not the account exists.
    if (user) this.sendLink('recovery', { userId: user.id, email: user.email }, 'Reset your True Lover password', redirectTo)
    return ok({})
  }

  private async resend(params: ResendParams) {
    await this.ready
    const to = params.email ?? params.phone ?? ''
    if (params.type === 'sms' || params.type === 'phone_change') {
      this.deps.mailbox.push({ kind: 'sms', to, subject: 'Your verification code', code: DEMO_OTP_CODE })
    } else {
      const user = params.email ? await this.lookupEmail(params.email) : null
      const kind: MailKind = params.type === 'email_change' ? 'email_change' : 'signup'
      this.sendLink(kind, { userId: user?.id, email: params.email }, 'Confirm your email', params.options?.emailRedirectTo)
    }
    return ok({ user: null, session: null, messageId: undefined })
  }

  private async signInWithOtp(params: OtpParams) {
    await this.ready
    if (params.phone) {
      this.deps.mailbox.push({ kind: 'sms', to: params.phone, subject: 'Your sign-in code', code: DEMO_OTP_CODE })
    } else if (params.email) {
      const user = await this.lookupEmail(params.email)
      this.sendLink('magiclink', { userId: user?.id, email: params.email }, 'Your sign-in link', params.options?.emailRedirectTo, DEMO_OTP_CODE)
    } else {
      return fail(new DemoAuthError('You must provide either an email or phone number', 400, 'validation_failed'))
    }
    return ok({ user: null, session: null, messageId: undefined })
  }

  private async verifyOtp(params: VerifyParams) {
    await this.ready
    if (params.token !== DEMO_OTP_CODE) return fail(new DemoAuthError('Token has expired or is invalid', 403, 'otp_expired'))
    const user =
      (params.phone ? await this.loadUser(`where u.phone = $1`, [params.phone]) : await this.lookupEmail(params.email ?? '')) ??
      (await this.createFromContact(params.email, params.phone))
    const session = await this.establish(user, 'SIGNED_IN')
    if (params.type === 'recovery') this.emit('PASSWORD_RECOVERY')
    return ok({ user: session.user, session })
  }

  private sendLink(kind: MailKind, who: { userId?: string; email?: string | null }, subject: string, redirectTo?: string, code?: string): void {
    const token = crypto.randomUUID()
    const record: LinkRecord = { kind, userId: who.userId, email: who.email ?? undefined, exp: Date.now() + LINK_TTL_MS }
    this.deps.store.set(LINK_PREFIX + token, JSON.stringify(record))
    const base = redirectTo ?? (typeof window === 'undefined' ? 'http://localhost/' : `${window.location.origin}/`)
    this.deps.mailbox.push({ kind, to: who.email ?? '', subject, link: `${base.split('#')[0]}#demo_token=${token}`, code })
  }
}

interface SignUpParams {
  email?: string
  phone?: string
  password: string
  options?: { data?: Record<string, unknown>; emailRedirectTo?: string }
}

interface OtpParams {
  email?: string
  phone?: string
  options?: { emailRedirectTo?: string; shouldCreateUser?: boolean }
}

interface VerifyParams {
  email?: string
  phone?: string
  token: string
  type: string
}

interface UpdateParams {
  email?: string
  phone?: string
  password?: string
  data?: Record<string, unknown>
}

interface ResendParams {
  type: string
  email?: string
  phone?: string
  options?: { emailRedirectTo?: string }
}
