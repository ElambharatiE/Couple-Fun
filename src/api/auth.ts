import { getSupabase } from '@/lib/supabase'
import { env } from '@/lib/env'
import { rpc } from './client'

export interface SignUpInput {
  email: string
  password: string
  username: string
  displayName: string
}

export async function signUp({ email, password, username, displayName }: SignUpInput) {
  const res = await getSupabase().auth.signUp({
    email,
    password,
    options: {
      data: { username: username.toLowerCase(), display_name: displayName },
      emailRedirectTo: `${env.appUrl}/onboarding`,
    },
  })
  if (res.error) throw new Error(res.error.message)
  return { session: res.data.session, needsVerification: !res.data.session }
}

export async function signIn(email: string, password: string) {
  const res = await getSupabase().auth.signInWithPassword({ email, password })
  if (res.error) throw new Error(res.error.message)
  return res.data.session
}

export async function signOut(scope: 'local' | 'global' = 'local') {
  const res = await getSupabase().auth.signOut({ scope })
  if (res.error) throw new Error(res.error.message)
}

export async function requestPasswordReset(email: string) {
  const res = await getSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${env.appUrl}/reset-password` })
  if (res.error) throw new Error(res.error.message)
}

export async function updatePassword(password: string) {
  const res = await getSupabase().auth.updateUser({ password })
  if (res.error) throw new Error(res.error.message)
}

export async function updateEmail(email: string) {
  const res = await getSupabase().auth.updateUser({ email }, { emailRedirectTo: `${env.appUrl}/app/settings` })
  if (res.error) throw new Error(res.error.message)
}

export async function resendVerification(email: string) {
  const res = await getSupabase().auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${env.appUrl}/onboarding` } })
  if (res.error) throw new Error(res.error.message)
}

export async function sendPhoneOtp(phone: string) {
  const res = await getSupabase().auth.signInWithOtp({ phone })
  if (res.error) throw new Error(res.error.message)
}

export async function verifyPhoneOtp(phone: string, token: string) {
  const res = await getSupabase().auth.verifyOtp({ phone, token, type: 'sms' })
  if (res.error) throw new Error(res.error.message)
  return res.data.session
}

export async function isUsernameAvailable(username: string): Promise<boolean> {
  return rpc<boolean>('is_username_available', { p_username: username })
}

export async function currentSession() {
  const res = await getSupabase().auth.getSession()
  if (res.error) throw new Error(res.error.message)
  return res.data.session
}
