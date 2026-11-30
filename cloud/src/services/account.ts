import type { Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { recordError } from '@/services/crashLog';
import { getSupabase, isCloudConfigured } from '@/services/supabase';
import { resumeLock, suspendLock } from '@/state/lockSuspension';
import type { DateKey } from '@/types';

/**
 * Account = a Supabase Auth user. Three ways in:
 *   - Google  (OAuth in the system browser, PKCE, deep link back)
 *   - Apple   (same browser flow — works on Android too)
 *   - Email   (any address + password; reset link by email)
 * Once signed in the app is fully usable offline; the session is cached on
 * the phone and only the paid plan talks to the cloud (sync).
 */

export type Provider = 'google' | 'apple' | 'email';

export interface CloudProfile {
  id: string;
  email: string;
  display_name: string;
  premium_until: DateKey | null;
  premium_source: string | null;
}

export class AccountError extends Error {
  constructor(message: string, public code: string = 'account') {
    super(message);
  }
}

/** Deep link the server redirects back to after OAuth / email links. */
export function authRedirectUrl(): string {
  return Linking.createURL('auth/callback');
}

export function billingReturnUrl(): string {
  return Linking.createURL('billing/return');
}

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'That email and password do not match.';
  if (m.includes('email not confirmed')) return 'Check your inbox and confirm your email first.';
  if (m.includes('user already registered')) return 'There is already an account with that email — sign in instead.';
  if (m.includes('password should be')) return 'Use a password of at least 6 characters.';
  if (m.includes('network') || m.includes('fetch')) return 'No connection. Sign in needs the internet once; after that the app works offline.';
  return message;
}

function requireCloud(): void {
  if (!isCloudConfigured()) {
    throw new AccountError('This build was made without cloud settings. Add EXPO_PUBLIC_SUPABASE_URL and the anon key, then rebuild.', 'unconfigured');
  }
}

export async function getSession(): Promise<Session | null> {
  if (!isCloudConfigured()) return null;
  const { data } = await getSupabase().auth.getSession();
  return data.session;
}

export async function signInWithEmail(email: string, password: string): Promise<Session> {
  requireCloud();
  const { data, error } = await getSupabase().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error) throw new AccountError(friendly(error.message), 'auth');
  if (!data.session) throw new AccountError('Sign-in did not return a session.', 'auth');
  return data.session;
}

export async function signUpWithEmail(email: string, password: string, displayName: string): Promise<{ session: Session | null; needsConfirmation: boolean }> {
  requireCloud();
  const { data, error } = await getSupabase().auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: { emailRedirectTo: authRedirectUrl(), data: { display_name: displayName.trim() } },
  });
  if (error) throw new AccountError(friendly(error.message), 'auth');
  return { session: data.session, needsConfirmation: !data.session };
}

export async function sendPasswordReset(email: string): Promise<void> {
  requireCloud();
  const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: authRedirectUrl() });
  if (error) throw new AccountError(friendly(error.message), 'auth');
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await getSupabase().auth.updateUser({ password });
  if (error) throw new AccountError(friendly(error.message), 'auth');
}

/**
 * OAuth through the system browser. The browser returns to
 * excerpts-cloud://auth/callback?code=… which we exchange for a session.
 */
export async function signInWithProvider(provider: 'google' | 'apple'): Promise<Session> {
  requireCloud();
  const supabase = getSupabase();
  const redirectTo = authRedirectUrl();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: provider === 'google' ? { access_type: 'offline', prompt: 'select_account' } : undefined,
    },
  });
  if (error || !data.url) throw new AccountError(friendly(error?.message ?? 'Could not start sign-in.'), 'auth');

  suspendLock(5 * 60_000); // the browser takes the foreground
  let result: WebBrowser.WebBrowserAuthSessionResult;
  try {
    result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo, { showInRecents: false });
  } finally {
    resumeLock();
  }
  if (result.type !== 'success') throw new AccountError('Sign-in was cancelled.', 'cancelled');
  const session = await completeAuthFromUrl(result.url);
  if (!session) throw new AccountError('The sign-in link did not contain a session.', 'auth');
  return session;
}

/**
 * Turns an auth deep link (OAuth return, confirmation or reset link) into a
 * session. Handles both PKCE (`?code=`) and token-fragment links.
 */
export async function completeAuthFromUrl(url: string): Promise<Session | null> {
  const supabase = getSupabase();
  const parsed = Linking.parse(url);
  const query = (parsed.queryParams ?? {}) as Record<string, string | undefined>;
  if (query.error_description || query.error) {
    throw new AccountError(String(query.error_description ?? query.error), 'auth');
  }
  if (query.code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(String(query.code));
    if (error) throw new AccountError(friendly(error.message), 'auth');
    return data.session;
  }
  const hash = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
  if (hash) {
    const params = parseFragment(hash);
    const access_token = params.access_token;
    const refresh_token = params.refresh_token;
    if (access_token && refresh_token) {
      const { data, error } = await supabase.auth.setSession({ access_token, refresh_token });
      if (error) throw new AccountError(friendly(error.message), 'auth');
      return data.session;
    }
  }
  return null;
}

function parseFragment(fragment: string): Record<string, string> {
  const out: Record<string, string> = {};
  fragment.split('&').forEach((pair) => {
    const i = pair.indexOf('=');
    if (i <= 0) return;
    try {
      out[decodeURIComponent(pair.slice(0, i))] = decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
    } catch {
      /* skip malformed */
    }
  });
  return out;
}

export function isAuthUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const parsed = Linking.parse(url);
  return (parsed.path ?? '').replace(/^\/+/, '') === 'auth/callback';
}

export function isBillingReturnUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const parsed = Linking.parse(url);
  return (parsed.path ?? '').replace(/^\/+/, '') === 'billing/return';
}

export async function signOut(): Promise<void> {
  if (!isCloudConfigured()) return;
  try {
    await getSupabase().auth.signOut();
  } catch (e) {
    recordError(e, 'signOut');
  }
}

export async function fetchProfile(user: User): Promise<CloudProfile | null> {
  const { data, error } = await getSupabase().from('profiles').select('id, email, display_name, premium_until, premium_source').eq('id', user.id).maybeSingle();
  if (error) throw new AccountError(friendly(error.message), 'profile');
  if (!data) return null;
  return {
    id: data.id as string,
    email: (data.email as string | null) ?? user.email ?? '',
    display_name: (data.display_name as string | null) ?? '',
    premium_until: (data.premium_until as DateKey | null) ?? null,
    premium_source: (data.premium_source as string | null) ?? null,
  };
}

export async function saveProfileName(userId: string, displayName: string): Promise<void> {
  const { error } = await getSupabase().from('profiles').update({ display_name: displayName.trim() }).eq('id', userId);
  if (error) throw new AccountError(friendly(error.message), 'profile');
}

/** Starts a checkout session on the server; returns the page to open. */
export async function createCheckout(provider?: 'paystack' | 'stripe'): Promise<{ url: string; reference: string }> {
  const { data, error } = await getSupabase().functions.invoke('create-checkout', {
    body: { provider, return_url: billingReturnUrl() },
  });
  if (error) throw new AccountError(friendly(error.message ?? 'Could not start checkout.'), 'checkout');
  if (!data?.url) throw new AccountError(String(data?.error ?? 'Checkout is not configured yet on the server.'), 'checkout');
  return { url: String(data.url), reference: String(data.reference ?? '') };
}

/** Opens the hosted payment page and waits for the return deep link. */
export async function openCheckout(url: string): Promise<'returned' | 'dismissed'> {
  suspendLock(15 * 60_000);
  try {
    const res = await WebBrowser.openAuthSessionAsync(url, billingReturnUrl(), { showInRecents: true });
    return res.type === 'success' ? 'returned' : 'dismissed';
  } finally {
    resumeLock();
  }
}

/** Activation codes (the offline edition's scheme) redeemed on the server. */
export async function redeemActivationCode(code: string): Promise<DateKey> {
  const { data, error } = await getSupabase().rpc('redeem_activation_code', { code: code.trim() });
  if (error) throw new AccountError(friendly(error.message), 'code');
  return String(data) as DateKey;
}

export async function deleteAccountOnServer(): Promise<void> {
  const { error } = await getSupabase().rpc('delete_account');
  if (error) throw new AccountError(friendly(error.message), 'delete');
}

export function providerOf(user: User | null): Provider | '' {
  const p = user?.app_metadata?.provider as string | undefined;
  if (p === 'google' || p === 'apple') return p;
  if (p === 'email') return 'email';
  return '';
}
