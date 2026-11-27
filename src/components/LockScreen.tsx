import { Feather } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { checkBiometrics, openBiometricEnrollment } from '@/services/auth';
import { useLock } from '@/state/LockProvider';
import { useTheme } from '@/theme/ThemeProvider';

/** Full-screen fingerprint gate shown on cold start and every resume. */
export function LockScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { attemptUnlock, busy, message } = useLock();
  const [enrolled, setEnrolled] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    checkBiometrics().then((a) => {
      if (!cancelled) setEnrolled(a.hasHardware && a.isEnrolled);
    });
    return () => {
      cancelled = true;
    };
  }, [message]);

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
            Locked · fingerprint required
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
          <Feather name="shield" size={44} color={theme.colors.accent} />
        </View>
        {message ? (
          <Txt variant="label" tone={enrolled === false ? 'danger' : 'secondary'} align="center">
            {message}
          </Txt>
        ) : (
          <Txt variant="label" tone="secondary" align="center">
            Your tasks, notes, journal and finances stay sealed on this phone until you scan.
          </Txt>
        )}
      </View>

      <View style={{ gap: 10 }}>
        <Button label="Scan Fingerprint to Unlock Excerpts" icon="unlock" size="lg" onPress={() => attemptUnlock()} loading={busy} fullWidth />
        {enrolled === false ? (
          <Button label="Open phone settings to enroll a fingerprint" variant="ghost" onPress={openBiometricEnrollment} fullWidth />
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
