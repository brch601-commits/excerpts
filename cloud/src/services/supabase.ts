import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';
import { AppState } from 'react-native';

/**
 * The one Supabase client. Sessions persist in AsyncStorage (the storage
 * supabase-js expects on React Native); tokens refresh while the app is in
 * the foreground. Everything the client can reach is limited by Row Level
 * Security on the server — the anon key in the APK is not a secret.
 */

interface CloudConfig {
  url: string;
  anonKey: string;
}

export function cloudConfig(): CloudConfig {
  const extra = (Constants.expoConfig?.extra ?? {}) as Partial<Record<'supabaseUrl' | 'supabaseAnonKey', string>>;
  return {
    url: (extra.supabaseUrl ?? process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim(),
    anonKey: (extra.supabaseAnonKey ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim(),
  };
}

/** False when the APK was built without EXPO_PUBLIC_SUPABASE_URL / ANON_KEY. */
export function isCloudConfigured(): boolean {
  const c = cloudConfig();
  return c.url.startsWith('http') && c.anonKey.length > 20;
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (client) return client;
  const c = cloudConfig();
  client = createClient(c.url || 'https://unconfigured.invalid', c.anonKey || 'unconfigured', {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
    global: {
      headers: { 'x-excerpts-client': 'android' },
    },
  });
  // Refresh tokens only while the app is in the foreground (supabase-js guidance).
  AppState.addEventListener('change', (state) => {
    if (!client) return;
    if (state === 'active') client.auth.startAutoRefresh();
    else client.auth.stopAutoRefresh();
  });
  return client;
}
