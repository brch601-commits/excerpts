import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { authenticateWithPassword, clearLockPassword, passwordProblem, setLockPassword } from '@/services/auth';

export type PasswordSheetMode = 'set' | 'change' | 'remove';

interface PasswordSheetProps {
  visible: boolean;
  mode: PasswordSheetMode;
  onClose: () => void;
  /** Called after the secure store was updated; `set` tells whether a password now exists. */
  onDone: (set: boolean) => void;
}

/** Set, change or remove the Excerpts password (Settings → Security). */
export function PasswordSheet({ visible, mode, onClose, onDone }: PasswordSheetProps) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setCurrent('');
    setNext('');
    setConfirm('');
    setError(null);
  }, [visible, mode]);

  const title = mode === 'set' ? 'Set a password' : mode === 'change' ? 'Change password' : 'Remove password';

  const submit = async () => {
    setError(null);
    setBusy(true);
    try {
      if (mode !== 'set') {
        const check = await authenticateWithPassword(current);
        if (!check.ok) {
          setError(check.message);
          return;
        }
      }
      if (mode === 'remove') {
        await clearLockPassword();
        onDone(false);
        onClose();
        return;
      }
      const problem = passwordProblem(next, confirm);
      if (problem) {
        setError(problem);
        return;
      }
      await setLockPassword(next);
      onDone(true);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={title} footer={<Button label={mode === 'remove' ? 'Remove password' : 'Save password'} onPress={submit} loading={busy} size="lg" fullWidth variant={mode === 'remove' ? 'danger' : 'primary'} />}>
      <Txt variant="label" tone="secondary" style={{ marginTop: -6 }}>
        {mode === 'set'
          ? 'An Excerpts-only password, kept in this phone’s secure store. It never syncs and cannot be recovered — if you forget it and biometrics are off, the only way back in is to reinstall.'
          : mode === 'change'
            ? 'Confirm the current password, then choose a new one.'
            : 'Confirm the current password to remove it. If biometrics are off too, the lock turns off.'}
      </Txt>
      <View style={{ gap: 10 }}>
        {mode !== 'set' ? <TextField label="Current password" value={current} onChangeText={setCurrent} placeholder="Current password" secureTextEntry autoCapitalize="none" autoFocus /> : null}
        {mode !== 'remove' ? (
          <>
            <TextField label={mode === 'change' ? 'New password' : 'Password'} value={next} onChangeText={setNext} placeholder="At least 4 characters" secureTextEntry autoCapitalize="none" autoFocus={mode === 'set'} />
            <TextField label="Confirm" value={confirm} onChangeText={setConfirm} placeholder="Type it again" secureTextEntry autoCapitalize="none" returnKeyType="done" onSubmitEditing={submit} />
          </>
        ) : null}
        {error ? (
          <Txt variant="label" tone="danger">
            {error}
          </Txt>
        ) : null}
      </View>
    </Sheet>
  );
}
