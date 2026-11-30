import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { AccountError, sendPasswordReset, signInWithEmail, signInWithProvider, signUpWithEmail } from '@/services/account';
import { hapticSuccess, hapticWarning } from '@/services/haptics';
import { useAccount } from '@/state/AccountProvider';
import { useTheme } from '@/theme/ThemeProvider';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Mode = 'signin' | 'signup' | 'reset';

/**
 * The front door. Sign in once (internet needed for that moment); after that
 * the app works fully offline, and the cloud catches up on its own.
 */
export default function SignInScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { configured } = useAccount();

  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'google' | 'apple' | 'email' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fail = (e: unknown) => {
    hapticWarning();
    if (e instanceof AccountError && e.code === 'cancelled') return;
    setError(e instanceof Error ? e.message : 'Something went wrong.');
  };

  const provider = async (p: 'google' | 'apple') => {
    setError(null);
    setNotice(null);
    setBusy(p);
    try {
      await signInWithProvider(p);
      hapticSuccess();
      router.replace('/');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const submitEmail = async () => {
    setError(null);
    setNotice(null);
    const addr = email.trim();
    if (!EMAIL_RE.test(addr)) {
      setError('Enter a valid email address.');
      return;
    }
    if (mode !== 'reset' && password.length < 6) {
      setError('Your password needs at least 6 characters.');
      return;
    }
    setBusy('email');
    try {
      if (mode === 'signin') {
        await signInWithEmail(addr, password);
        hapticSuccess();
        router.replace('/');
      } else if (mode === 'signup') {
        const { needsConfirmation } = await signUpWithEmail(addr, password, name);
        hapticSuccess();
        if (needsConfirmation) {
          setNotice(`We sent a confirmation link to ${addr}. Open it on this phone, then come back and sign in.`);
          setMode('signin');
        } else {
          router.replace('/');
        }
      } else {
        await sendPasswordReset(addr);
        hapticSuccess();
        setNotice(`If ${addr} has an account, a reset link is on its way. Open it on this phone to choose a new password.`);
        setMode('signin');
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const Divider = () => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: theme.colors.border }} />
      <Txt variant="caption" tone="tertiary">
        or with email
      </Txt>
      <View style={{ flex: 1, height: 1, backgroundColor: theme.colors.border }} />
    </View>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24, paddingHorizontal: 20, gap: 18 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <BrandMark size={44} />
        <View>
          <Txt variant="title">Excerpts Cloud</Txt>
          <Txt variant="caption" tone="secondary">
            Offline-first · syncs when you are online
          </Txt>
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <Txt variant="display">{mode === 'signup' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Welcome back'}</Txt>
        <Txt variant="body" tone="secondary">
          {mode === 'reset'
            ? 'Enter the email you signed up with and we will send a link.'
            : 'Sign in once. After that, everything you write is saved on this phone instantly and sent to the cloud in the background whenever you are connected.'}
        </Txt>
      </View>

      {!configured ? (
        <Card variant="outline">
          <Txt variant="label" tone="danger">
            This build has no cloud settings yet. The app still works fully offline; to enable sign-in and sync, add the Supabase URL and anon key to the build (see cloud/supabase/SETUP.md) and rebuild.
          </Txt>
        </Card>
      ) : null}

      {mode !== 'reset' ? (
        <View style={{ gap: 10 }}>
          <ProviderButton label="Continue with Google" icon="google" loading={busy === 'google'} disabled={!!busy || !configured} onPress={() => provider('google')} />
          <ProviderButton label="Continue with Apple" icon="apple" loading={busy === 'apple'} disabled={!!busy || !configured} onPress={() => provider('apple')} />
          <Divider />
        </View>
      ) : null}

      <View style={{ gap: 12 }}>
        {mode === 'signup' ? <TextField label="Your name" value={name} onChangeText={setName} placeholder="How should Excerpts greet you?" autoCapitalize="words" /> : null}
        <TextField label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" returnKeyType="next" />
        {mode !== 'reset' ? (
          <TextField label="Password" value={password} onChangeText={setPassword} placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'} secureTextEntry autoCapitalize="none" returnKeyType="go" onSubmitEditing={submitEmail} />
        ) : null}
        {error ? (
          <Txt variant="label" tone="danger">
            {error}
          </Txt>
        ) : null}
        {notice ? (
          <Card variant="tint">
            <Txt variant="label">{notice}</Txt>
          </Card>
        ) : null}
        <Button
          label={mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          icon={mode === 'reset' ? 'mail' : 'log-in'}
          size="lg"
          fullWidth
          loading={busy === 'email'}
          disabled={!!busy || !configured}
          onPress={submitEmail}
        />
      </View>

      <View style={{ gap: 10, alignItems: 'center' }}>
        {mode === 'signin' ? (
          <>
            <Pressable onPress={() => { setMode('signup'); setError(null); }} accessibilityRole="button">
              <Txt variant="label" tone="accent">
                New here? Create an account
              </Txt>
            </Pressable>
            <Pressable onPress={() => { setMode('reset'); setError(null); }} accessibilityRole="button">
              <Txt variant="label" tone="secondary">
                Forgot your password?
              </Txt>
            </Pressable>
          </>
        ) : (
          <Pressable onPress={() => { setMode('signin'); setError(null); }} accessibilityRole="button">
            <Txt variant="label" tone="accent">
              Back to sign in
            </Txt>
          </Pressable>
        )}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', marginTop: 6 }}>
        <Feather name="lock" size={13} color={theme.colors.textTertiary} />
        <Txt variant="caption" tone="tertiary" align="center">
          Your entries are stored on this phone. Cloud sync is optional and only runs on the Plus plan.
        </Txt>
      </View>
    </ScrollView>
  );
}

function ProviderButton({ label, icon, loading, disabled, onPress }: { label: string; icon: 'google' | 'apple'; loading: boolean; disabled: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }: { pressed: boolean }) => ({
        height: 54,
        borderRadius: 16,
        backgroundColor: icon === 'apple' ? theme.colors.navPill : theme.colors.surface,
        borderWidth: icon === 'apple' ? 0 : 1.5,
        borderColor: theme.colors.border,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        opacity: disabled ? 0.6 : pressed ? 0.8 : 1,
      })}
    >
      <Feather name={icon === 'google' ? 'globe' : 'smartphone'} size={18} color={icon === 'apple' ? theme.colors.navIcon : theme.colors.accentStrong} />
      <Txt variant="bodyStrong" tone="inherit" style={{ color: icon === 'apple' ? theme.colors.navIcon : theme.colors.text }}>
        {loading ? 'Opening…' : label}
      </Txt>
    </Pressable>
  );
}
