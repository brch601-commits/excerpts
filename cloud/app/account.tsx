import { Feather } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useState } from 'react';
import { Alert, Switch, View } from 'react-native';

import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { buildBackupZip, pickBackupFile, readBackup, restoreBackup, sendBackupByEmail } from '@/services/backup';
import { hapticSuccess } from '@/services/haptics';
import { useAccount } from '@/state/AccountProvider';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDayLong } from '@/utils/dates';

/** Who you are, what plan you are on, how sync is doing — and the exits. */
export default function AccountScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { settings, updateSettings, profile: localProfile, bumpData } = useApp();
  const { user, profile, isPremium, premiumUntil, sync, syncNow, signOut, deleteAccount, refreshProfile } = useAccount();
  const [busy, setBusy] = useState<string | null>(null);
  const [fileStatus, setFileStatus] = useState<string | null>(null);

  const exportBackup = async () => {
    setBusy('export');
    setFileStatus(null);
    try {
      const backup = await buildBackupZip(db, Constants.expoConfig?.version ?? '1.0.0', true);
      const outcome = await sendBackupByEmail(backup, settings.backup_email, localProfile?.display_name ?? '');
      setFileStatus(outcome === 'cancelled' ? 'Export cancelled.' : `Backup file ready (${(backup.bytes / (1024 * 1024)).toFixed(1)} MB) — ${outcome === 'sent' ? 'sent' : outcome === 'saved' ? 'saved as a draft' : 'handed to the app you chose'}.`);
    } catch (e) {
      setFileStatus(`Export failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    } finally {
      setBusy(null);
    }
  };

  const restoreFromFile = async () => {
    const picked = await pickBackupFile().catch(() => null);
    if (!picked) return;
    const ok = await new Promise<boolean>((resolve) =>
      Alert.alert('Restore from file', `Replace everything on this phone with ${picked.name}? With Plus, the restored entries then sync to the cloud as well.`, [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Restore', style: 'destructive', onPress: () => resolve(true) },
      ]),
    );
    if (!ok) return;
    setBusy('restore');
    try {
      const payload = await readBackup(picked.uri);
      const summary = await restoreBackup(db, payload);
      bumpData();
      setFileStatus(`Restored ${summary.tasks} tasks, ${summary.notes} notes, ${summary.journalEntries} journal entries and ${summary.expenses} expenses.`);
      syncNow().catch(() => undefined);
    } catch (e) {
      setFileStatus(`Restore failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    } finally {
      setBusy(null);
    }
  };

  const provider = settings.account_provider || 'email';
  const email = profile?.email || settings.account_email || user?.email || '';

  const stateLabel: Record<typeof sync.state, string> = {
    'signed-out': 'Signed out',
    paused: isPremium ? 'Paused' : 'Needs Plus',
    offline: 'Offline — will sync when connected',
    idle: 'Up to date',
    syncing: 'Syncing…',
    error: 'Needs attention',
  };

  const doSignOut = () => {
    Alert.alert(
      'Sign out',
      'Keep this phone\'s entries (you can sign back in later), or erase them from this phone? Nothing in the cloud is deleted either way.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Keep entries',
          onPress: async () => {
            setBusy('out');
            await signOut();
            router.replace('/auth/sign-in');
          },
        },
        {
          text: 'Erase & sign out',
          style: 'destructive',
          onPress: async () => {
            setBusy('out');
            await signOut({ erase: true });
            router.replace('/auth/sign-in');
          },
        },
      ],
    );
  };

  const doDelete = () => {
    Alert.alert(
      'Delete account',
      'This deletes your account, everything synced to the cloud and the entries on this phone. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete everything',
          style: 'destructive',
          onPress: async () => {
            setBusy('delete');
            try {
              await deleteAccount();
              router.replace('/auth/sign-in');
            } catch (e) {
              Alert.alert('Could not delete', e instanceof Error ? e.message : 'Try again when you are online.');
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const row = (title: string, subtitle: string, right?: React.ReactNode) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8 }}>
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong">{title}</Txt>
        <Txt variant="caption" tone="tertiary">
          {subtitle}
        </Txt>
      </View>
      {right}
    </View>
  );

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <View style={{ flex: 1 }}>
          <Txt variant="display">Account</Txt>
          <Txt variant="label" tone="secondary">
            {email || 'Not signed in'}
          </Txt>
        </View>
      </View>

      <Card variant={isPremium ? 'navy' : 'tint'}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: isPremium ? 'rgba(255,255,255,0.12)' : theme.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name={isPremium ? 'cloud' : 'cloud-off'} size={20} color={isPremium ? '#FFFFFF' : theme.colors.accentStrong} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="heading" style={isPremium ? { color: '#FFFFFF' } : undefined}>
              {isPremium ? 'Plus plan' : 'Free plan'}
            </Txt>
            <Txt variant="caption" style={{ color: isPremium ? 'rgba(255,255,255,0.72)' : theme.colors.textSecondary }}>
              {isPremium ? `Cloud sync on · until ${premiumUntil ? formatDayLong(premiumUntil) : '—'}` : 'Everything stays on this phone. Plus adds cloud sync.'}
            </Txt>
          </View>
        </View>
        <Button label={isPremium ? 'Manage plan' : 'See plans'} icon="credit-card" size="sm" variant={isPremium ? 'secondary' : 'primary'} onPress={() => router.push('/pricing')} style={{ marginTop: 12, alignSelf: 'flex-start' }} />
      </Card>

      <Card>
        <Txt variant="micro" tone="secondary" style={{ marginBottom: 6 }}>
          Sync
        </Txt>
        {row(
          stateLabel[sync.state],
          sync.state === 'error'
            ? sync.error
            : sync.lastSyncAt
              ? `Last synced ${new Date(sync.lastSyncAt).toLocaleString()} · ${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting`
              : `${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting to upload`,
          <IconButton icon="refresh-cw" onPress={() => { syncNow().catch(() => undefined); refreshProfile().catch(() => undefined); }} accessibilityLabel="Sync now" />,
        )}
        {row('Cloud sync', isPremium ? 'Push and pull in the background whenever online.' : 'Turns on with the Plus plan.', <Switch value={settings.sync_enabled} onValueChange={(v: boolean) => updateSettings({ sync_enabled: v })} trackColor={{ true: theme.colors.accent, false: theme.colors.border }} thumbColor="#FFFFFF" />)}
        {row('Use mobile data', 'Off = sync only on Wi-Fi. Photos and voice clips can be large.', <Switch value={settings.sync_on_cellular} onValueChange={(v: boolean) => updateSettings({ sync_on_cellular: v })} trackColor={{ true: theme.colors.accent, false: theme.colors.border }} thumbColor="#FFFFFF" />)}
        {sync.lastReport ? (
          <Txt variant="caption" tone="tertiary" style={{ marginTop: 4 }}>
            Last round: {sync.lastReport.pushed} sent · {sync.lastReport.applied + sync.lastReport.deleted} received · {sync.lastReport.mediaUploaded + sync.lastReport.mediaDownloaded} files
          </Txt>
        ) : null}
      </Card>

      <Card>
        <Txt variant="micro" tone="secondary" style={{ marginBottom: 6 }}>
          Signed in with
        </Txt>
        {row(provider === 'google' ? 'Google' : provider === 'apple' ? 'Apple' : 'Email & password', email)}
        <Button label="Sign out" icon="log-out" size="sm" variant="secondary" loading={busy === 'out'} onPress={doSignOut} style={{ alignSelf: 'flex-start', marginTop: 4 }} />
      </Card>

      <Card>
        <Txt variant="micro" tone="secondary" style={{ marginBottom: 6 }}>
          Backup file
        </Txt>
        <Txt variant="caption" tone="secondary" style={{ marginBottom: 10 }}>
          A zip with your database, recordings and photos — handy even without Plus. Share it to Gmail, Drive or anywhere; restore it on any phone.
        </Txt>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label="Export" icon="upload" size="sm" variant="secondary" loading={busy === 'export'} onPress={exportBackup} style={{ flex: 1 }} />
          <Button label="Restore from file" icon="download" size="sm" variant="ghost" loading={busy === 'restore'} onPress={restoreFromFile} style={{ flex: 1 }} />
        </View>
        {fileStatus ? (
          <Txt variant="caption" tone="secondary" style={{ marginTop: 8 }}>
            {fileStatus}
          </Txt>
        ) : null}
      </Card>

      <Card variant="outline">
        <Txt variant="bodyStrong" style={{ marginBottom: 4 }}>
          Delete account
        </Txt>
        <Txt variant="caption" tone="secondary" style={{ marginBottom: 10 }}>
          Removes your account and all synced data from the cloud, and the entries on this phone.
        </Txt>
        <Button label="Delete my account" icon="trash-2" size="sm" variant="danger" loading={busy === 'delete'} onPress={doDelete} style={{ alignSelf: 'flex-start' }} />
      </Card>

      <Txt variant="caption" tone="tertiary" align="center" onPress={() => { hapticSuccess(); refreshProfile().catch(() => undefined); }}>
        Plan status refreshed {settings.premium_checked_at ? new Date(settings.premium_checked_at).toLocaleString() : 'never'} · tap to refresh
      </Txt>
    </Screen>
  );
}
