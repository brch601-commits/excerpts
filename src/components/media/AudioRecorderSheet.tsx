import { Feather } from '@expo/vector-icons';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Typography';
import { hapticMedium, hapticSuccess } from '@/services/haptics';
import { importRecording } from '@/services/media';
import { resumeLock, suspendLock } from '@/state/lockSuspension';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDuration } from '@/utils/format';

interface AudioRecorderSheetProps {
  visible: boolean;
  onClose: () => void;
  onSaved: (relativePath: string, durationSeconds: number) => void;
}

type Phase = 'idle' | 'recording' | 'paused' | 'saving' | 'denied';

/** In-app voice recorder: record, pause, resume, save. Files go to private storage. */
export function AudioRecorderSheet({ visible, onClose, onSaved }: AudioRecorderSheetProps) {
  const theme = useTheme();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setPhase('idle');
      setError(null);
    }
  }, [visible]);

  const start = async () => {
    setError(null);
    try {
      suspendLock(60_000);
      const permission = await AudioModule.requestRecordingPermissionsAsync().finally(resumeLock);
      if (!permission.granted) {
        setPhase('denied');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      hapticMedium();
      setPhase('recording');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start recording.');
    }
  };

  const pause = () => {
    recorder.pause();
    setPhase('paused');
  };

  const resume = () => {
    recorder.record();
    setPhase('recording');
  };

  const stopAndSave = async () => {
    setPhase('saving');
    try {
      const durationSeconds = Math.round((state.durationMillis ?? 0) / 1000);
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = recorder.uri;
      if (!uri) throw new Error('The recording file was not created.');
      const relative = await importRecording(uri);
      hapticSuccess();
      onSaved(relative, durationSeconds);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the recording.');
      setPhase('idle');
    }
  };

  const discard = async () => {
    try {
      if (phase === 'recording' || phase === 'paused') await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch {
      /* ignore */
    }
    onClose();
  };

  const active = phase === 'recording' || phase === 'paused';
  const seconds = Math.floor((state.durationMillis ?? 0) / 1000);

  return (
    <Sheet visible={visible} onClose={discard} title="Voice recording" scroll={false} maxHeight={0.6}>
      <View style={{ alignItems: 'center', gap: 18, paddingVertical: 8 }}>
        <Txt variant="display" style={{ fontSize: 44, lineHeight: 52, fontVariant: ['tabular-nums'] }}>
          {formatDuration(seconds)}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28 }}>
          {Array.from({ length: 24 }, (_, i) => {
            const level = phase === 'recording' ? 6 + Math.abs(Math.sin((seconds * 3 + i) * 0.9)) * 18 : 4;
            return <View key={i} style={{ width: 4, height: level, borderRadius: 2, backgroundColor: phase === 'recording' ? theme.colors.accent : theme.colors.border }} />;
          })}
        </View>
        {phase === 'denied' ? (
          <Txt variant="label" tone="danger" align="center">
            Microphone access was denied. Allow it in your phone settings to record voice notes.
          </Txt>
        ) : null}
        {error ? (
          <Txt variant="label" tone="danger" align="center">
            {error}
          </Txt>
        ) : null}

        <Pressable
          onPress={phase === 'recording' ? pause : phase === 'paused' ? resume : start}
          disabled={phase === 'saving'}
          accessibilityRole="button"
          accessibilityLabel={phase === 'recording' ? 'Pause recording' : phase === 'paused' ? 'Resume recording' : 'Start recording'}
          style={({ pressed }: { pressed: boolean }) => ({
            width: 84,
            height: 84,
            borderRadius: 42,
            backgroundColor: phase === 'recording' ? theme.colors.danger : theme.colors.accent,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Feather name={phase === 'recording' ? 'pause' : 'mic'} size={30} color="#FFFFFF" />
        </Pressable>
        <Txt variant="caption" tone="tertiary">
          {phase === 'recording' ? 'Recording… tap to pause' : phase === 'paused' ? 'Paused · tap to resume' : 'Tap to start recording'}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Discard" variant="ghost" onPress={discard} style={{ flex: 1 }} />
        <Button label="Save clip" icon="check" onPress={stopAndSave} disabled={!active || seconds === 0} loading={phase === 'saving'} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}
