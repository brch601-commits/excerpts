import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { useAccount } from '@/state/AccountProvider';
import { useTheme } from '@/theme/ThemeProvider';

/** The little cloud status on Home: synced / waiting / offline / off. Tap → Account. */
export function SyncPill() {
  const theme = useTheme();
  const router = useRouter();
  const { user, isPremium, sync, configured } = useAccount();
  if (!configured || !user) return null;

  let icon = 'cloud';
  let label = 'Synced';
  let color = theme.colors.success;
  if (!isPremium) {
    icon = 'cloud-off';
    label = 'Local only';
    color = theme.colors.textTertiary;
  } else if (sync.state === 'syncing') {
    icon = 'refresh-cw';
    label = 'Syncing';
    color = theme.colors.accentStrong;
  } else if (sync.state === 'offline') {
    icon = 'wifi-off';
    label = sync.pending > 0 ? `${sync.pending} waiting` : 'Offline';
    color = theme.colors.warning;
  } else if (sync.state === 'error') {
    icon = 'alert-circle';
    label = 'Sync issue';
    color = theme.colors.danger;
  } else if (sync.pending > 0) {
    icon = 'upload-cloud';
    label = `${sync.pending} waiting`;
    color = theme.colors.accentStrong;
  }

  return (
    <Pressable
      onPress={() => router.push('/account')}
      accessibilityRole="button"
      accessibilityLabel={`Cloud: ${label}`}
      style={({ pressed }: { pressed: boolean }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 36,
        paddingHorizontal: 12,
        borderRadius: 18,
        backgroundColor: theme.colors.surface,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Feather name={icon} size={13} color={color} />
      <Txt variant="caption" tone="secondary">
        {label}
      </Txt>
    </Pressable>
  );
}
