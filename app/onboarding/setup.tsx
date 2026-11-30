import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen, ScreenHeader } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { completeOnboarding, setDisplayName } from '@/db/repositories/profile';
import { armLock, authenticateWithBiometrics, checkBiometrics, openBiometricEnrollment, type BiometricAvailability } from '@/services/auth';
import { hapticSuccess } from '@/services/haptics';
import { ensureNotificationPermission, scheduleEndOfDayPrompt, scheduleMorningPrompt } from '@/services/notifications';
import { useApp } from '@/state/AppProvider';
import { useLock } from '@/state/LockProvider';
import { useTheme } from '@/theme/ThemeProvider';

export default function SetupScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { profile, settings, refreshProfile, updateSettings } = useApp();
  const { markArmedAndUnlocked } = useLock();

  const [name, setName] = useState(profile?.display_name ?? '');
  const [nameSaved, setNameSaved] = useState(false);
  const [availability, setAvailability] = useState<BiometricAvailability | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    checkBiometrics().then(setAvailability);
  }, []);

  const saveName = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter the name you want to be greeted with.');
      return;
    }
    setError(null);
    await setDisplayName(db, trimmed);
    setNameSaved(true);
    hapticSuccess();
  };

  const activate = async () => {
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Save your name first.');
      return;
    }
    setBusy(true);
    try {
      const fresh = await checkBiometrics();
      setAvailability(fresh);
      if (!fresh.hasHardware) {
        setError('This phone has no fingerprint sensor, so Excerpts cannot be secured here.');
        return;
      }
      if (!fresh.isEnrolled) {
        setError('No fingerprint is enrolled yet. Add one in your phone settings, then tap Activate again.');
        return;
      }
      const outcome = await authenticateWithBiometrics('Confirm your fingerprint to activate Excerpts');
      if (!outcome.ok) {
        setError(outcome.message);
        return;
      }
      await completeOnboarding(db, trimmed);
      await armLock();
      await refreshProfile();
      markArmedAndUnlocked();
      hapticSuccess();
      // Best effort: permissions can also be granted later from Settings.
      const allowed = await ensureNotificationPermission();
      if (allowed) {
        const id = await scheduleEndOfDayPrompt(settings.end_of_day_time, settings.end_of_day_notification_id);
        const morningId = settings.morning_enabled ? await scheduleMorningPrompt(settings.morning_time, settings.morning_notification_id) : null;
        await updateSettings({ end_of_day_notification_id: id ?? '', morning_notification_id: morningId ?? '' });
      }
      router.replace('/(tabs)');
    } finally {
      setBusy(false);
    }
  };

  const step = (n: number, title: string, done: boolean) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: done ? theme.colors.success : theme.colors.navPill, alignItems: 'center', justifyContent: 'center' }}>
        {done ? <Feather name="check" size={14} color="#FFFFFF" /> : <Txt variant="micro" tone="inherit" style={{ color: theme.colors.navIcon }}>{n}</Txt>}
      </View>
      <Txt variant="heading">{title}</Txt>
    </View>
  );

  return (
    <Screen keyboard>
      <ScreenHeader title="Set up Excerpts" subtitle="Two quick steps. Nothing leaves this phone." onBack={() => router.back()} />

      <Card>
        <View style={{ gap: 14 }}>
          {step(1, 'Enter your name', nameSaved)}
          <TextField value={name} onChangeText={(t) => { setName(t); setNameSaved(false); }} placeholder="How should we greet you?" autoCapitalize="words" returnKeyType="done" onSubmitEditing={saveName} maxLength={40} />
          <Button label={nameSaved ? 'Saved' : 'Save name'} icon={nameSaved ? 'check' : undefined} variant={nameSaved ? 'secondary' : 'primary'} onPress={saveName} />
        </View>
      </Card>

      <Card>
        <View style={{ gap: 14 }}>
          {step(2, 'Activate fingerprint scanner', false)}
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.surfaceTint, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="shield" size={20} color={theme.colors.accentStrong} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Txt variant="bodyStrong">Strictly protected</Txt>
              <Txt variant="label" tone="secondary">
                Excerpts can only be opened with the fingerprint scanner on this phone. No PIN, no password, no backdoor. It re-locks every time you leave the app.
              </Txt>
            </View>
          </View>
          {availability && !availability.isEnrolled ? (
            <View style={{ backgroundColor: theme.colors.warningSoft, borderRadius: theme.radius.input, padding: 12, gap: 8 }}>
              <Txt variant="label">
                {availability.hasHardware ? 'No fingerprint is enrolled on this phone yet.' : 'No fingerprint sensor was found on this phone.'}
              </Txt>
              {availability.hasHardware ? <Button label="Open phone settings" size="sm" variant="ghost" onPress={openBiometricEnrollment} /> : null}
            </View>
          ) : null}
          {error ? (
            <Txt variant="label" tone="danger">
              {error}
            </Txt>
          ) : null}
          <Button label="Activate Fingerprint Scanner" icon="unlock" size="lg" onPress={activate} loading={busy} fullWidth />
        </View>
      </Card>
    </Screen>
  );
}
