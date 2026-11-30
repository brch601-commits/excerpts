import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen, ScreenHeader } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { updatePassword } from '@/services/account';
import { hapticSuccess } from '@/services/haptics';
import { useAccount } from '@/state/AccountProvider';

/** Reached from the password-reset email link. */
export default function ResetPasswordScreen() {
  const router = useRouter();
  const { clearRecovery } = useAccount();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    if (password.length < 6) {
      setError('Use at least 6 characters.');
      return;
    }
    if (password !== again) {
      setError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await updatePassword(password);
      hapticSuccess();
      clearRecovery();
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen keyboard>
      <ScreenHeader title="Choose a new password" subtitle="You opened a reset link. Set the password you want to use from now on." />
      <Card>
        <View style={{ gap: 12 }}>
          <TextField label="New password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" placeholder="At least 6 characters" />
          <TextField label="Repeat it" value={again} onChangeText={setAgain} secureTextEntry autoCapitalize="none" placeholder="Same password again" returnKeyType="go" onSubmitEditing={save} />
          {error ? (
            <Txt variant="label" tone="danger">
              {error}
            </Txt>
          ) : null}
          <Button label="Save password" icon="check" size="lg" fullWidth loading={busy} onPress={save} />
          <Button label="Not now" variant="ghost" size="sm" fullWidth onPress={() => { clearRecovery(); router.replace('/'); }} />
        </View>
      </Card>
    </Screen>
  );
}
