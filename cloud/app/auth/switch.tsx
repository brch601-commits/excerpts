import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen, ScreenHeader } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { useAccount } from '@/state/AccountProvider';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Shown when a different account signs in on a phone that already holds
 * another account's entries. The person decides what happens to them.
 */
export default function SwitchAccountScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { conflict, resolveConflict, user } = useAccount();
  const [busy, setBusy] = useState<'merge' | 'erase' | null>(null);

  const choose = async (choice: 'merge' | 'erase') => {
    setBusy(choice);
    try {
      await resolveConflict(choice);
      router.replace('/');
    } finally {
      setBusy(null);
    }
  };

  if (!conflict) {
    router.replace('/');
    return null;
  }

  return (
    <Screen>
      <ScreenHeader title="This phone has entries from another account" subtitle={`You signed in as ${user?.email ?? 'a different account'}. What should happen to the tasks, notes and journal already on this phone?`} />
      <Card variant="tint">
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="git-merge" size={20} color={theme.colors.accentStrong} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt variant="bodyStrong">Keep them and add them to this account</Txt>
            <Txt variant="label" tone="secondary">
              Everything on this phone becomes part of {user?.email ?? 'this account'} and syncs with it from now on.
            </Txt>
          </View>
        </View>
        <Button label="Keep and merge" icon="check" size="lg" fullWidth loading={busy === 'merge'} disabled={!!busy} onPress={() => choose('merge')} style={{ marginTop: 14 }} />
      </Card>
      <Card>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="trash-2" size={20} color={theme.colors.danger} />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt variant="bodyStrong">Erase them and start fresh</Txt>
            <Txt variant="label" tone="secondary">
              Removes the entries from this phone only. The other account's cloud copy (if it had Plus) is untouched.
            </Txt>
          </View>
        </View>
        <Button label="Erase this phone's entries" icon="trash-2" variant="danger" size="lg" fullWidth loading={busy === 'erase'} disabled={!!busy} onPress={() => choose('erase')} style={{ marginTop: 14 }} />
      </Card>
    </Screen>
  );
}
