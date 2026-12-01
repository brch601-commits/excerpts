import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, Switch, View } from 'react-native';

import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip, Segmented } from '@/components/ui/Chip';
import { ClockPicker, Stepper } from '@/components/ui/Pickers';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { setDisplayName } from '@/db/repositories/profile';
import { PasswordSheet, type PasswordSheetMode } from '@/components/PasswordSheet';
import { armLock, authenticateWithBiometrics, checkBiometrics, disarmLock } from '@/services/auth';
import { clearErrorLog, readErrorLog } from '@/services/crashLog';
import { PREMIUM } from '@/services/premium';
import { remainingInCycle } from '@/services/quoteRotation';
import { mediaSizeBytes } from '@/services/media';
import { ensureExactAlarmPermission, ensureNotificationPermission, getNotificationPermissionStatus } from '@/services/notifications';
import { useAccount } from '@/state/AccountProvider';
import { useApp } from '@/state/AppProvider';
import { useLock } from '@/state/LockProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { ThemePreference } from '@/types';
import { format12h } from '@/utils/dates';
import { CURRENCY_OPTIONS, formatMoney, parseAmount } from '@/utils/format';

export default function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { profile, settings, today, updateSettings, refreshProfile } = useApp();
  const { lockNow, markArmedAndUnlocked } = useLock();

  const [name, setName] = useState(profile?.display_name ?? '');
  const [budget, setBudget] = useState(settings.default_daily_budget > 0 ? String(settings.default_daily_budget) : '');
  const [notifGranted, setNotifGranted] = useState<boolean | null>(null);
  const [quotesLeft, setQuotesLeft] = useState<number | null>(null);
  const [errorLog, setErrorLog] = useState('');
  const [errorCopied, setErrorCopied] = useState(false);
  const mediaBytes = mediaSizeBytes();
  const account = useAccount();
  const syncLabel =
    account.sync.state === 'syncing' ? 'syncing…' : account.sync.state === 'offline' ? 'offline, will sync when connected' : account.sync.state === 'error' ? 'sync needs attention' : account.sync.pending > 0 ? `${account.sync.pending} waiting to sync` : 'synced';

  const [biometricLabel, setBiometricLabel] = useState('fingerprint');
  const [passwordSheet, setPasswordSheet] = useState<PasswordSheetMode | null>(null);
  const biometricOn = profile?.fingerprint_enabled === 1;
  const lockOn = settings.lock_enabled && (biometricOn || settings.lock_password_set);

  useEffect(() => {
    checkBiometrics().then((a) => setBiometricLabel(a.label));
  }, []);

  /** Biometrics on/off. The lock itself stays on while any method remains. */
  const toggleBiometric = async (on: boolean) => {
    if (!on) {
      await db.runAsync('UPDATE user_profile SET fingerprint_enabled = 0 WHERE id = 1');
      if (!settings.lock_password_set) {
        await disarmLock();
        await updateSettings({ lock_enabled: false });
      }
      await refreshProfile();
      return;
    }
    const outcome = await authenticateWithBiometrics(`Confirm your ${biometricLabel} to turn the lock on`);
    if (!outcome.ok) {
      Alert.alert('Not confirmed', outcome.message);
      return;
    }
    await db.runAsync('UPDATE user_profile SET fingerprint_enabled = 1 WHERE id = 1');
    await armLock();
    await updateSettings({ lock_enabled: true });
    await refreshProfile();
    markArmedAndUnlocked();
  };

  /** After the password sheet changed the secure store. */
  const onPasswordChanged = async (set: boolean) => {
    if (set) {
      await updateSettings({ lock_enabled: true, lock_password_set: true });
      markArmedAndUnlocked();
    } else if (biometricOn) {
      await updateSettings({ lock_password_set: false });
    } else {
      await disarmLock();
      await updateSettings({ lock_enabled: false, lock_password_set: false });
    }
  };

  useEffect(() => {
    getNotificationPermissionStatus().then(setNotifGranted);
    remainingInCycle(db).then(setQuotesLeft);
    readErrorLog().then(setErrorLog);
  }, [db]);

  const section = (title: string, children: React.ReactNode) => (
    <View style={{ gap: 10 }}>
      <Txt variant="micro" tone="tertiary">
        {title.toUpperCase()}
      </Txt>
      <Card>{children}</Card>
    </View>
  );

  const row = (label: string, sub: string | null, control: React.ReactNode) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8 }}>
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong">{label}</Txt>
        {sub ? (
          <Txt variant="caption" tone="tertiary">
            {sub}
          </Txt>
        ) : null}
      </View>
      {control}
    </View>
  );

  const toggle = (value: boolean, onChange: (v: boolean) => void) => (
    <Switch value={value} onValueChange={onChange} trackColor={{ true: theme.colors.accent, false: theme.colors.border }} thumbColor="#FFFFFF" />
  );

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        {lockOn ? <Button label="Lock now" icon="lock" size="sm" variant="navy" onPress={() => { lockNow(); router.back(); }} /> : null}
      </View>
      <View>
        <Txt variant="display">Settings</Txt>
        <Txt variant="label" tone="secondary">
          Everything here is stored on this phone only
        </Txt>
      </View>

      {section(
        'Profile',
        <View style={{ gap: 10 }}>
          <TextField label="Display name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={40} placeholder="Your name" />
          <Button
            label="Save name"
            size="sm"
            variant="secondary"
            disabled={!name.trim() || name.trim() === profile?.display_name}
            onPress={async () => {
              await setDisplayName(db, name);
              await refreshProfile();
            }}
          />
        </View>,
      )}

      {section(
        'Security',
        <View>
          {row(
            `Unlock with ${biometricLabel}`,
            lockOn && biometricOn
              ? `On. Excerpts locks every time it leaves the screen; your ${biometricLabel} reopens it${settings.lock_password_set ? ', with the password as fallback' : ''}.`
              : settings.lock_password_set
                ? 'Off. The password alone opens Excerpts.'
                : 'Off. Anyone with your unlocked phone can open Excerpts.',
            toggle(lockOn && biometricOn, (v) => toggleBiometric(v)),
          )}
          {row(
            'Excerpts password',
            settings.lock_password_set ? 'Set. Kept in this phone’s secure store; never synced.' : 'Not set. A password works on any phone, with or without a sensor.',
            settings.lock_password_set ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Button label="Change" size="sm" variant="secondary" onPress={() => setPasswordSheet('change')} />
                <Button label="Remove" size="sm" variant="ghost" onPress={() => setPasswordSheet('remove')} />
              </View>
            ) : (
              <Button label="Set" size="sm" variant="secondary" onPress={() => setPasswordSheet('set')} />
            ),
          )}
          {row(
            'Block screenshots',
            settings.block_screenshots
              ? Platform.OS === 'android'
                ? 'On: screenshots and screen recording are blocked and the recents preview is blank.'
                : 'On: the app is masked while inactive.'
              : 'Off: you can take screenshots of your notes and summaries.',
            toggle(settings.block_screenshots, (v) => updateSettings({ block_screenshots: v })),
          )}
        </View>,
      )}

      {section(
        'Day evaluation',
        <View>
          {row('Success threshold', 'Minimum share of the day\'s tasks that must be done', null)}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'center', paddingBottom: 8 }}>
            <Stepper value={settings.success_threshold} min={10} max={100} step={5} label="% of tasks" format={(v) => `${v}`} wrap={false} onChange={(v) => updateSettings({ success_threshold: v })} />
          </View>
          {row('Budget counts', 'Going over the daily budget makes the day unsuccessful', toggle(settings.success_requires_budget, (v) => updateSettings({ success_requires_budget: v })))}
        </View>,
      )}

      {section(
        'Morning plan',
        <View style={{ gap: 8 }}>
          {row(
            'Plan-your-day reminder',
            settings.morning_enabled ? `A notification every morning at ${format12h(settings.morning_time)}. Tap it to add today's tasks.` : 'Off. Turn it on to get a nudge to plan each morning.',
            toggle(settings.morning_enabled, (v) => updateSettings({ morning_enabled: v })),
          )}
          {settings.morning_enabled ? <ClockPicker value={settings.morning_time} onChange={(v) => updateSettings({ morning_time: v })} caption={(t) => `Remind me every morning at ${t}`} /> : null}
        </View>,
      )}

      {section(
        'End of day',
        <View style={{ gap: 8 }}>
          {row('Reflection prompt', `A local notification and the wrap-up screen at ${format12h(settings.end_of_day_time)}`, null)}
          <ClockPicker value={settings.end_of_day_time} onChange={(v) => updateSettings({ end_of_day_time: v })} caption={(t) => `Prompt every evening at ${t}`} />
          {row(
            'Notifications',
            notifGranted === null ? 'Checking…' : notifGranted ? 'Allowed. Task alarms, timer alerts and the evening prompt are on.' : 'Not allowed yet. Timers still count in-app; alerts need permission.',
            <Button
              label={notifGranted ? 'Allowed' : 'Allow'}
              size="sm"
              variant={notifGranted ? 'secondary' : 'primary'}
              disabled={!!notifGranted}
              onPress={async () => {
                const ok = await ensureNotificationPermission();
                setNotifGranted(ok);
                if (!ok) Alert.alert('Notifications blocked', 'Enable them for Excerpts in your phone settings.');
              }}
            />,
          )}
          {row(
            'My Gratitude Fortress',
            settings.fortress_enabled ? 'On the last evening of each month a notification opens the month\'s compilation.' : 'The month-end notification is off. The fortress is still built; open it from Home.',
            toggle(settings.fortress_enabled, (v) => updateSettings({ fortress_enabled: v })),
          )}
          <Button label="Open My Gratitude Fortress" icon="shield" size="sm" variant="secondary" onPress={() => router.push('/fortress')} />
          {Platform.OS === 'android'
            ? row(
                'Exact alarms',
                'Lets countdown alerts and task alarms fire on the exact second.',
                <Button
                  label="Check"
                  size="sm"
                  variant="secondary"
                  onPress={async () => {
                    const ok = await ensureExactAlarmPermission();
                    Alert.alert(ok ? 'Exact alarms allowed' : 'Exact alarms not allowed', ok ? 'Timer alerts will land on the second.' : 'Alerts may arrive a little late. Allow "Alarms & reminders" for Excerpts in Android settings.');
                  }}
                />,
              )
            : null}
        </View>,
      )}

      {section(
        'Account & cloud',
        <View>
          {row(
            account.user ? (settings.account_email || account.user.email || 'Signed in') : 'Not signed in',
            account.isPremium
              ? `Plus until ${account.premiumUntil ?? ''} · ${syncLabel}`
              : `Free plan · entries stay on this phone. Plus (${PREMIUM.priceLabel}) syncs them to the cloud.`,
            <Button label="Account" size="sm" variant="secondary" onPress={() => router.push('/account')} />,
          )}
          {row(account.isPremium ? 'Plan' : 'Get Plus', account.isPremium ? 'Extend or review your plan.' : 'Background sync, all your devices, restore on a new phone.', <Button label={account.isPremium ? 'Plans' : 'See plans'} size="sm" variant={account.isPremium ? 'secondary' : 'primary'} onPress={() => router.push('/pricing')} />)}
          {row('Accountability partners', account.partners.length > 0 ? `${account.partners.length} partner${account.partners.length === 1 ? '' : 's'} · choose what each may see` : 'Add someone by email or QR code (Plus).', <Button label="Partners" size="sm" variant="secondary" onPress={() => router.push('/partners')} />)}
          {row('Keep journal videos on this phone', settings.keep_videos_local ? 'On: videos stay on the phone after upload (uses space).' : 'Off: once a video is in the cloud it streams from there and the local copy is removed.', toggle(settings.keep_videos_local, (v) => updateSettings({ keep_videos_local: v })))}
        </View>,
      )}

      {section(
        'Money',
        <View style={{ gap: 10 }}>
          <View style={{ gap: 6 }}>
            <Txt variant="label" tone="secondary">
              Currency
            </Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {CURRENCY_OPTIONS.map((c) => (
                <Chip key={c} label={c} small selected={settings.currency_code === c} onPress={() => updateSettings({ currency_code: c })} />
              ))}
            </ScrollView>
          </View>
          <TextField label="Default daily budget" value={budget} onChangeText={setBudget} keyboardType="decimal-pad" placeholder="0 = none" hint={settings.default_daily_budget > 0 ? `Days without their own budget use ${formatMoney(settings.default_daily_budget, settings.currency_code)}.` : 'Pre-fills every day that has no budget of its own.'} />
          <Button label="Save budget" size="sm" variant="secondary" onPress={() => updateSettings({ default_daily_budget: parseAmount(budget) })} />
        </View>,
      )}

      {section(
        'Appearance & feel',
        <View style={{ gap: 10 }}>
          <Segmented
            options={[
              { key: 'system', label: 'System' },
              { key: 'light', label: 'Light' },
              { key: 'dark', label: 'Dark' },
            ]}
            value={settings.theme}
            onChange={(v: ThemePreference) => updateSettings({ theme: v })}
          />
          {row('Haptics', 'Subtle vibration on taps and timer events', toggle(settings.haptics_enabled, (v) => updateSettings({ haptics_enabled: v })))}
          {row('Timer sound', 'Play a chime in-app when a countdown hits zero', toggle(settings.timer_sound_enabled, (v) => updateSettings({ timer_sound_enabled: v })))}
        </View>,
      )}

      {section(
        'About',
        <View>
          {row('Excerpts', `Version ${Constants.expoConfig?.version ?? '1.0.0'} · ${Constants.expoConfig?.extra?.appVariant === 'development' ? 'development build' : 'release build'}`, null)}
          {row('Offline-first', 'Every entry is saved on this phone the moment you write it. Only the Plus plan talks to the cloud, and only to your own project.', <Feather name="cloud" size={20} color={theme.colors.textSecondary} />)}
          {row('Private storage', `Recordings and photos: ${(mediaBytes / (1024 * 1024)).toFixed(1)} MB inside the app sandbox. Android auto-backup is disabled.`, <Feather name="hard-drive" size={20} color={theme.colors.textSecondary} />)}
          {row('Discipline quotes', quotesLeft === null ? '370 bundled' : `${quotesLeft} of 370 left before the next reshuffle`, <Feather name="zap" size={20} color={theme.colors.textSecondary} />)}
          {row(
            'Last error',
            errorLog ? 'Something went wrong recently. Copy this and send it to whoever maintains the app.' : 'No errors recorded.',
            errorLog ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <Button
                  label={errorCopied ? 'Copied' : 'Copy'}
                  size="sm"
                  variant="secondary"
                  onPress={async () => {
                    await Clipboard.setStringAsync(errorLog);
                    setErrorCopied(true);
                    setTimeout(() => setErrorCopied(false), 1500);
                  }}
                />
                <Button label="Clear" size="sm" variant="ghost" onPress={() => { clearErrorLog(); setErrorLog(''); }} />
              </View>
            ) : (
              <Feather name="check-circle" size={20} color={theme.colors.success} />
            ),
          )}
          {errorLog ? (
            <View style={{ backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius.input, padding: 12 }}>
              <Txt variant="caption" tone="secondary" selectable style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }}>
                {errorLog.slice(0, 1500)}
              </Txt>
            </View>
          ) : null}
        </View>,
      )}
      <PasswordSheet visible={passwordSheet !== null} mode={passwordSheet ?? 'set'} onClose={() => setPasswordSheet(null)} onDone={onPasswordChanged} />
    </Screen>
  );
}
