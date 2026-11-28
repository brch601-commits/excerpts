import { Feather } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useState } from 'react';
import { Alert, Linking, View } from 'react-native';

import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { buildBackupZip, pickBackupFile, readBackup, restoreBackup, sendBackupByEmail } from '@/services/backup';
import { hapticSuccess, hapticWarning } from '@/services/haptics';
import { PREMIUM, checkActivationCode, formatCodeForDisplay, isPremiumActive } from '@/services/premium';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDayLong } from '@/utils/dates';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function UpgradeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { settings, today, profile, updateSettings, refreshProfile, bumpData } = useApp();

  const active = isPremiumActive(settings, today);
  const [email, setEmail] = useState(settings.backup_email);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const saveEmail = async () => {
    const trimmed = email.trim();
    if (trimmed && !EMAIL_RE.test(trimmed)) {
      Alert.alert('Check the address', 'That does not look like an email address.');
      return;
    }
    await updateSettings({ backup_email: trimmed });
    hapticSuccess();
  };

  const activate = async () => {
    setCodeError(null);
    setActivating(true);
    try {
      const result = await checkActivationCode(code, today);
      if (!result.ok) {
        hapticWarning();
        setCodeError(
          result.reason === 'format'
            ? 'That code is not in the right format (EXC-XXXXXXXX-XXXX-XXXXXXXX).'
            : result.reason === 'expired'
              ? 'This code has already expired.'
              : 'This code is not valid.',
        );
        return;
      }
      await updateSettings({ premium_until: result.expires, premium_code: formatCodeForDisplay(code) });
      hapticSuccess();
      setCode('');
      Alert.alert('Cloud backup activated', `Active until ${formatDayLong(result.expires)}.`);
    } finally {
      setActivating(false);
    }
  };

  const backupNow = async () => {
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      Alert.alert('Add your email first', 'The backup is emailed to the address you enter above.');
      return;
    }
    if (trimmed !== settings.backup_email) await updateSettings({ backup_email: trimmed });
    setBackingUp(true);
    setStatus('Packing your data…');
    try {
      const appVersion = Constants.expoConfig?.version ?? '0';
      let backup = await buildBackupZip(db, appVersion, true);
      if (backup.bytes > 24 * 1024 * 1024) {
        const dataOnly = await new Promise<boolean>((resolve) =>
          Alert.alert(
            'Backup is large',
            `${(backup.bytes / (1024 * 1024)).toFixed(0)} MB is more than most mail apps accept (25 MB). Send the data without photos and recordings?`,
            [
              { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
              { text: 'Data only', onPress: () => resolve(true) },
            ],
          ),
        );
        if (!dataOnly) {
          setStatus(null);
          return;
        }
        backup = await buildBackupZip(db, appVersion, false);
      }
      setStatus('Opening your mail app…');
      const outcome = await sendBackupByEmail(backup, trimmed, profile?.display_name ?? '');
      if (outcome === 'sent' || outcome === 'saved' || outcome === 'shared') {
        await updateSettings({ last_backup_at: new Date().toISOString() });
        hapticSuccess();
        setStatus(outcome === 'sent' ? 'Backup sent.' : outcome === 'saved' ? 'Saved as a draft in your mail app — remember to send it.' : 'Backup handed to the app you chose.');
      } else if (outcome === 'cancelled') {
        setStatus('Cancelled.');
      } else {
        setStatus('No mail or sharing app was found on this phone.');
      }
    } catch (e) {
      setStatus(`Backup failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    } finally {
      setBackingUp(false);
    }
  };

  const restore = async () => {
    const picked = await pickBackupFile().catch(() => null);
    if (!picked) return;
    hapticWarning();
    const confirmed = await new Promise<boolean>((resolve) =>
      Alert.alert('Replace everything on this phone?', `All current tasks, notes, journal, expenses and settings will be replaced with the contents of "${picked.name}". This cannot be undone.`, [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Restore', style: 'destructive', onPress: () => resolve(true) },
      ]),
    );
    if (!confirmed) return;
    setRestoring(true);
    setStatus('Restoring…');
    try {
      const payload = await readBackup(picked.uri);
      const summary = await restoreBackup(db, payload);
      await refreshProfile();
      bumpData();
      hapticSuccess();
      setStatus(`Restored ${summary.tasks} tasks, ${summary.notes} notes, ${summary.journalEntries} journal entries, ${summary.expenses} expenses and ${summary.mediaFiles} media files from ${formatDayLong(summary.createdAt.slice(0, 10))}.`);
    } catch (e) {
      setStatus(`Restore failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    } finally {
      setRestoring(false);
    }
  };

  const feature = (icon: string, text: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Feather name={icon} size={15} color={theme.colors.accentStrong} />
      <Txt variant="label" style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );

  return (
    <Screen keyboard>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        {active ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: theme.colors.successSoft, paddingHorizontal: 12, height: 32, borderRadius: 16 }}>
            <Feather name="check-circle" size={14} color={theme.colors.success} />
            <Txt variant="micro" tone="success">
              ACTIVE UNTIL {formatDayLong(settings.premium_until).toUpperCase()}
            </Txt>
          </View>
        ) : null}
      </View>

      <View>
        <Txt variant="micro" tone="secondary">
          UPGRADE
        </Txt>
        <Txt variant="display">Cloud backup</Txt>
        <Txt variant="body" tone="secondary">
          Everything in Excerpts — tasks, notes, checklists, journal, recordings, photos, expenses — packed into one file and sent to your own Gmail, so it is safe if this phone is lost.
        </Txt>
      </View>

      <Card variant="tint">
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
          <Txt variant="display">{PREMIUM.priceLabel.split(' ')[0]}</Txt>
          <Txt variant="label" tone="secondary">
            {PREMIUM.priceLabel.split(' ').slice(1).join(' ')}
          </Txt>
        </View>
        <View style={{ gap: 8, marginTop: 12 }}>
          {feature('upload-cloud', 'One-tap backup to your Gmail, as often as you like')}
          {feature('download-cloud', 'Restore on any phone from the emailed file')}
          {feature('wifi-off', 'Excerpts still never connects to the internet — your mail app does the sending')}
          {feature('lock', 'Nobody but you ever holds a copy')}
        </View>
      </Card>

      <Card>
        <Txt variant="heading">Your Gmail address</Txt>
        <Txt variant="caption" tone="tertiary" style={{ marginBottom: 10 }}>
          Backups are emailed here. Only stored on this phone.
        </Txt>
        <TextField value={email} onChangeText={setEmail} placeholder="you@gmail.com" keyboardType="email-address" autoCapitalize="none" returnKeyType="done" onSubmitEditing={saveEmail} />
        <Button label="Save email" size="sm" variant="secondary" style={{ marginTop: 10, alignSelf: 'flex-start' }} disabled={email.trim() === settings.backup_email} onPress={saveEmail} />
      </Card>

      {!active ? (
        <Card>
          <Txt variant="heading">Activate</Txt>
          <Txt variant="caption" tone="tertiary" style={{ marginBottom: 10 }}>
            {PREMIUM.paymentUrl
              ? `Pay ${PREMIUM.priceLabel} and you receive an activation code by email. Enter it below.`
              : `Ask the person who gave you Excerpts for an activation code (${PREMIUM.priceLabel}).`}
          </Txt>
          {PREMIUM.paymentUrl ? (
            <Button label={`Pay ${PREMIUM.priceLabel.split(' ')[0]} — opens your browser`} icon="external-link" variant="navy" style={{ marginBottom: 12 }} onPress={() => Linking.openURL(PREMIUM.paymentUrl).catch(() => Alert.alert('Could not open the payment page'))} />
          ) : null}
          <TextField value={code} onChangeText={setCode} placeholder="EXC-XXXXXXXX-XXXX-XXXXXXXX" autoCapitalize="characters" error={codeError ?? undefined} returnKeyType="done" onSubmitEditing={activate} />
          <Button label="Activate cloud backup" icon="unlock" style={{ marginTop: 10 }} onPress={activate} loading={activating} disabled={code.trim().length < 10} fullWidth />
        </Card>
      ) : null}

      <Card>
        <Txt variant="heading">Back up</Txt>
        <Txt variant="caption" tone="tertiary" style={{ marginBottom: 10 }}>
          {settings.last_backup_at ? `Last backup ${formatDayLong(settings.last_backup_at.slice(0, 10))}.` : 'No backup made yet.'}
        </Txt>
        <Button label="Back up now to my Gmail" icon="upload-cloud" fullWidth size="lg" onPress={backupNow} loading={backingUp} disabled={!active || restoring} />
        {!active ? (
          <Txt variant="caption" tone="tertiary" align="center" style={{ marginTop: 8 }}>
            Activate the plan above to enable backups.
          </Txt>
        ) : null}
        <Button label="Restore from a backup file" icon="download-cloud" variant="ghost" fullWidth style={{ marginTop: 10 }} onPress={restore} loading={restoring} disabled={backingUp} />
        {status ? (
          <Txt variant="label" tone="secondary" style={{ marginTop: 12 }}>
            {status}
          </Txt>
        ) : null}
      </Card>

      {active && settings.premium_code ? (
        <Txt variant="caption" tone="tertiary" align="center">
          Activated with {settings.premium_code}
        </Txt>
      ) : null}
    </Screen>
  );
}
