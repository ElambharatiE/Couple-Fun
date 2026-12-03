export const env = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL ?? '',
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
  demoMode: import.meta.env.VITE_DEMO_MODE === 'true',
  phoneAuth: import.meta.env.VITE_ENABLE_PHONE_AUTH === 'true',
  turnUrl: import.meta.env.VITE_TURN_URL ?? '',
  turnUsername: import.meta.env.VITE_TURN_USERNAME ?? '',
  turnCredential: import.meta.env.VITE_TURN_CREDENTIAL ?? '',
  giphyKey: import.meta.env.VITE_GIPHY_API_KEY ?? '',
  appUrl: import.meta.env.VITE_APP_URL ?? (typeof window !== 'undefined' ? window.location.origin : ''),
}

export const isSupabaseConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey)
