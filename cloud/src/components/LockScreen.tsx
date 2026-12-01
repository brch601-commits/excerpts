import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { checkBiometrics, openBiometricEnrollment } from '@/services/auth';
import { useLock } from '@/state/LockProvider';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Full-screen gate shown on cold start and every resume. Fingerprint / face
 * when biometrics are enabled, the Excerpts password when one is set — or
 * both, with the password as the fallback.
 */
export function LockScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { attemptUnlock, unlockWithPassword, busy, message, methods } = useLock();
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [label, setLabel] = useState('fingerprint');
  const [usePassword, setUsePassword] = useState(!methods.biometric);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);

  useEffect(() => {
    let cancelled = false;
    checkBiometrics().then((a) => {
      if (cancelled) return;
      setEnrolled(a.hasHardware && a.isEnrolled);
      setLabel(a.label);
    });
    return () => {
      cancelled = true;
    };
  }, [message]);

  useEffect(() => {
    if (!methods.biometric) setUsePassword(true);
  }, [methods.biometric]);

  const submitPassword = async () => {
    if (!password) return;
    const outcome = await unlockWithPassword(password);
    if (!outcome.ok) setPassword('');
  };

  const passwordMode = methods.password && (usePassword || !methods.biometric);

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        paddingTop: insets.top + 24,
        paddingBottom: insets.bottom + 24,
        paddingHorizontal: 28,
        justifyContent: 'space-between',
      }}
    >
      <View style={{ alignItems: 'center', marginTop: 40, gap: 14 }}>
        <BrandMark size={84} />
        <Txt variant="display">Excerpts</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Feather name="lock" size={13} color={theme.colors.textSecondary} />
          <Txt variant="label" tone="secondary">
            Locked · {passwordMode ? 'password' : label} required
          </Txt>
        </View>
      </View>

      <View style={{ alignItems: 'center', gap: 16 }}>
        <View
          style={{
            width: 120,
            height: 120,
            borderRadius: 60,
            backgroundColor: theme.colors.surface,
            borderWidth: 1,
            borderColor: theme.colors.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Feather name={passwordMode ? 'key' : 'shield'} size={44} color={theme.colors.accent} />
        </View>
        {message ? (
          <Txt variant="label" tone={enrolled === false && !passwordMode ? 'danger' : 'secondary'} align="center">
            {message}
          </Txt>
        ) : (
          <Txt variant="label" tone="secondary" align="center">
            Your tasks, notes, journal and finances stay sealed on this phone until you unlock.
          </Txt>
        )}
        {passwordMode ? (
          <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', backgroundColor: theme.colors.surface, borderRadius: theme.radius.cardSm, borderWidth: 1, borderColor: theme.colors.border, paddingLeft: 14 }}>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Excerpts password"
              placeholderTextColor={theme.colors.textTertiary}
              secureTextEntry={!show}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              returnKeyType="go"
              onSubmitEditing={submitPassword}
              style={{ flex: 1, paddingVertical: 14, fontSize: 16, color: theme.colors.text }}
              accessibilityLabel="Excerpts password"
            />
            <Pressable onPress={() => setShow((v) => !v)} accessibilityRole="button" accessibilityLabel={show ? 'Hide password' : 'Show password'} style={{ padding: 14 }}>
              <Feather name={show ? 'eye-off' : 'eye'} size={18} color={theme.colors.textSecondary} />
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={{ gap: 10 }}>
        {passwordMode ? (
          <Button label="Unlock Excerpts" icon="unlock" size="lg" onPress={submitPassword} loading={busy} fullWidth disabled={!password} />
        ) : (
          <Button label={`Unlock with ${label}`} icon="unlock" size="lg" onPress={() => attemptUnlock()} loading={busy} fullWidth />
        )}
        {methods.biometric && methods.password ? (
          <Button label={passwordMode ? `Use ${label} instead` : 'Use password instead'} variant="ghost" onPress={() => setUsePassword((v) => !v)} fullWidth />
        ) : null}
        {!passwordMode && enrolled === false ? (
          <Button label={`Open phone settings to enroll ${label}`} variant="ghost" onPress={openBiometricEnrollment} fullWidth />
        ) : null}
      </View>
    </View>
  );
}

/** Opaque mask while the app is inactive (app switcher / biometric sheet). */
export function PrivacyCurtain() {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <BrandMark size={72} />
      <Txt variant="heading">Excerpts</Txt>
    </View>
  );
}
