import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen, ScreenHeader } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { completeOnboarding, setDisplayName } from '@/db/repositories/profile';
import {
  armLock,
  authenticateWithBiometrics,
  checkBiometrics,
  clearLockPassword,
  openBiometricEnrollment,
  passwordProblem,
  setLockPassword,
  type BiometricAvailability,
} from '@/services/auth';
import { hapticSuccess } from '@/services/haptics';
import { ensureNotificationPermission, scheduleEndOfDayPrompt, scheduleMorningPrompt } from '@/services/notifications';
import { useAccount } from '@/state/AccountProvider';
import { useApp } from '@/state/AppProvider';
import { useLock } from '@/state/LockProvider';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * First run: name, then how to lock the app — the phone's biometrics
 * (fingerprint / face), an Excerpts password, both, or neither — then the
 * Free / Plus choice.
 */
export default function SetupScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { profile, settings, refreshProfile, updateSettings } = useApp();
  const { markArmedAndUnlocked } = useLock();
  const { profile: cloudProfile, user } = useAccount();

  const suggestedName = profile?.display_name || cloudProfile?.display_name || (user?.user_metadata?.display_name as string | undefined) || (user?.user_metadata?.full_name as string | undefined) || '';
  const [name, setName] = useState(suggestedName);
  const [nameSaved, setNameSaved] = useState(false);
  const [availability, setAvailability] = useState<BiometricAvailability | null>(null);
  const [useBiometric, setUseBiometric] = useState(false);
  const [usePassword, setUsePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    checkBiometrics().then((a) => {
      setAvailability(a);
      setUseBiometric(a.hasHardware && a.isEnrolled);
    });
  }, []);

  const biometricLabel = availability?.label ?? 'fingerprint';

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

  /** Daily prompts (best effort — permissions can also be granted later from Settings). */
  const scheduleDailyPrompts = async () => {
    const allowed = await ensureNotificationPermission();
    if (!allowed) return;
    const id = await scheduleEndOfDayPrompt(settings.end_of_day_time, settings.end_of_day_notification_id);
    const morningId = settings.morning_enabled ? await scheduleMorningPrompt(settings.morning_time, settings.morning_notification_id) : null;
    await updateSettings({ end_of_day_notification_id: id ?? '', morning_notification_id: morningId ?? '' });
  };

  const finish = async (lock: { biometric: boolean; password: boolean }) => {
    const trimmed = name.trim();
    await completeOnboarding(db, trimmed);
    await db.runAsync('UPDATE user_profile SET fingerprint_enabled = ? WHERE id = 1', [lock.biometric ? 1 : 0]);
    const anyLock = lock.biometric || lock.password;
    if (anyLock) await armLock();
    await updateSettings({ lock_enabled: anyLock, lock_password_set: lock.password });
    await refreshProfile();
    if (anyLock) markArmedAndUnlocked();
    hapticSuccess();
    await scheduleDailyPrompts();
    router.replace('/onboarding/plan');
  };

  const continueSetup = async () => {
    setError(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Save your name first.');
      return;
    }
    setBusy(true);
    try {
      let biometric = false;
      if (useBiometric) {
        const fresh = await checkBiometrics();
        setAvailability(fresh);
        if (!fresh.hasHardware) {
          setError('This phone has no fingerprint or face sensor. Switch biometrics off, or lock with a password.');
          return;
        }
        if (!fresh.isEnrolled) {
          setError(`No ${fresh.label} is enrolled yet. Add one in your phone settings, or lock with a password.`);
          return;
        }
        const outcome = await authenticateWithBiometrics(`Confirm your ${fresh.label} to lock Excerpts`);
        if (!outcome.ok) {
          setError(outcome.message);
          return;
        }
        biometric = true;
      }
      if (usePassword) {
        const problem = passwordProblem(password, confirm);
        if (problem) {
          setError(problem);
          return;
        }
        await setLockPassword(password);
      } else {
        await clearLockPassword();
      }
      await finish({ biometric, password: usePassword });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not finish setup.');
    } finally {
      setBusy(false);
    }
  };

  /** Finish without any lock (it can be switched on later in Settings → Security). */
  const skipLock = async () => {
    setError(null);
    if (!name.trim()) {
      setError('Save your name first.');
      return;
    }
    setBusy(true);
    try {
      await clearLockPassword();
      await finish({ biometric: false, password: false });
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

  const optionRow = (icon: string, title: string, body: string, value: boolean, onChange: (v: boolean) => void, disabled?: boolean) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: disabled ? 0.55 : 1 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: theme.colors.surfaceTint, alignItems: 'center', justifyContent: 'center' }}>
        <Feather name={icon} size={18} color={theme.colors.accentStrong} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt variant="bodyStrong">{title}</Txt>
        <Txt variant="caption" tone="secondary">
          {body}
        </Txt>
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: theme.colors.accent, false: theme.colors.border }} thumbColor="#FFFFFF" />
    </View>
  );

  const biometricsReady = !!availability?.hasHardware && !!availability?.isEnrolled;

  return (
    <Screen keyboard>
      <ScreenHeader title="Set up Excerpts" subtitle="Two quick steps. Your entries live on this phone; the cloud mirrors them on the Plus plan." onBack={() => router.back()} />

      <Card>
        <View style={{ gap: 14 }}>
          {step(1, 'Enter your name', nameSaved)}
          <TextField value={name} onChangeText={(t) => { setName(t); setNameSaved(false); }} placeholder="How should we greet you?" autoCapitalize="words" returnKeyType="done" onSubmitEditing={saveName} maxLength={40} />
          <Button label={nameSaved ? 'Saved' : 'Save name'} icon={nameSaved ? 'check' : undefined} variant={nameSaved ? 'secondary' : 'primary'} onPress={saveName} />
        </View>
      </Card>

      <Card>
        <View style={{ gap: 16 }}>
          {step(2, 'Lock Excerpts (optional)', false)}
          <Txt variant="label" tone="secondary">
            Choose how the app opens. Both can be on at once — then your password is the fallback when the sensor is not available. Change it any time in Settings → Security.
          </Txt>
          {optionRow(
            availability?.supportsFace && !availability.supportsFingerprint ? 'smile' : 'shield',
            `Unlock with ${biometricLabel}`,
            biometricsReady ? 'The phone’s own sensor; re-locks every time you leave the app.' : availability?.hasHardware ? `No ${biometricLabel} enrolled on this phone yet.` : 'No fingerprint or face sensor on this phone.',
            useBiometric,
            setUseBiometric,
            !biometricsReady,
          )}
          {availability && availability.hasHardware && !availability.isEnrolled ? (
            <Button label="Open phone settings to enroll" size="sm" variant="ghost" onPress={openBiometricEnrollment} />
          ) : null}
          {optionRow('key', 'Unlock with a password', 'An Excerpts-only password, kept in the phone’s secure store. Never synced.', usePassword, setUsePassword)}
          {usePassword ? (
            <View style={{ gap: 10 }}>
              <TextField label="Password" value={password} onChangeText={setPassword} placeholder="At least 4 characters" secureTextEntry autoCapitalize="none" />
              <TextField label="Confirm password" value={confirm} onChangeText={setConfirm} placeholder="Type it again" secureTextEntry autoCapitalize="none" returnKeyType="done" onSubmitEditing={continueSetup} />
            </View>
          ) : null}
          {error ? (
            <Txt variant="label" tone="danger">
              {error}
            </Txt>
          ) : null}
          <Button
            label={useBiometric || usePassword ? 'Turn the lock on and continue' : 'Continue without a lock'}
            icon={useBiometric || usePassword ? 'lock' : 'arrow-right'}
            size="lg"
            onPress={useBiometric || usePassword ? continueSetup : skipLock}
            loading={busy}
            fullWidth
          />
          {useBiometric || usePassword ? <Button label="Skip for now" variant="ghost" size="sm" onPress={skipLock} disabled={busy} fullWidth /> : null}
        </View>
      </Card>
    </Screen>
  );
}
