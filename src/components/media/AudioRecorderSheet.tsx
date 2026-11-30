import { Feather } from '@expo/vector-icons';
import { RecordingPresets, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Typography';
import { useTicker } from '@/hooks/useTicker';
import { recordError } from '@/services/crashLog';
import { hapticMedium, hapticSuccess } from '@/services/haptics';
import { importRecording } from '@/services/media';
import { releaseMicrophone } from '@/services/microphone';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDuration } from '@/utils/format';

interface AudioRecorderSheetProps {
  visible: boolean;
  onClose: () => void;
  onSaved: (relativePath: string, durationSeconds: number) => void;
}

type Phase = 'starting' | 'recording' | 'paused' | 'saving' | 'error';

/**
 * In-app voice recorder. Open it only after prepareMicrophone() succeeded:
 * recording starts automatically, pause/resume with the big button, Save
 * moves the .m4a into private storage.
 *
 * The elapsed time shown is kept by this component from wall-clock
 * timestamps, so the counter ticks even if the native status poll lags.
 */
export function AudioRecorderSheet({ visible, onClose, onSaved }: AudioRecorderSheetProps) {
  const theme = useTheme();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<Phase>('starting');
  const [error, setError] = useState<string | null>(null);
  const accumulated = useRef(0); // ms recorded before the current run
  const runStartedAt = useRef<number | null>(null);
  const now = useTicker(visible && phase === 'recording', 250);

  const elapsedMs = accumulated.current + (runStartedAt.current ? now - runStartedAt.current : 0);
  const seconds = Math.floor(Math.max(elapsedMs, state.durationMillis ?? 0) / 1000);

  // Auto-start when opened.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    accumulated.current = 0;
    runStartedAt.current = null;
    setError(null);
    setPhase('starting');
    (async () => {
      try {
        await recorder.prepareToRecordAsync();
        if (cancelled) return;
        recorder.record();
        runStartedAt.current = Date.now();
        hapticMedium();
        setPhase('recording');
      } catch (e) {
        recordError(e, 'recorder start');
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Could not start recording.');
          setPhase('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const pause = () => {
    try {
      recorder.pause();
    } catch (e) {
      recordError(e, 'recorder pause');
    }
    if (runStartedAt.current) accumulated.current += Date.now() - runStartedAt.current;
    runStartedAt.current = null;
    setPhase('paused');
  };

  const resume = () => {
    try {
      recorder.record();
      runStartedAt.current = Date.now();
      setPhase('recording');
    } catch (e) {
      recordError(e, 'recorder resume');
      setError(e instanceof Error ? e.message : 'Could not resume.');
      setPhase('error');
    }
  };

  const retry = async () => {
    setError(null);
    setPhase('starting');
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
      accumulated.current = 0;
      runStartedAt.current = Date.now();
      setPhase('recording');
    } catch (e) {
      recordError(e, 'recorder retry');
      setError(e instanceof Error ? e.message : 'Could not start recording.');
      setPhase('error');
    }
  };

  const stopAndSave = async () => {
    if (runStartedAt.current) accumulated.current += Date.now() - runStartedAt.current;
    runStartedAt.current = null;
    const durationSeconds = Math.max(1, Math.round(Math.max(accumulated.current, state.durationMillis ?? 0) / 1000));
    setPhase('saving');
    try {
      await recorder.stop();
      const uri = recorder.uri ?? state.url ?? null;
      if (!uri) throw new Error('The recording file was not created.');
      const relative = await importRecording(uri);
      await releaseMicrophone();
      hapticSuccess();
      onSaved(relative, durationSeconds);
      onClose();
    } catch (e) {
      recordError(e, 'recorder save');
      setError(e instanceof Error ? e.message : 'Could not save the recording.');
      setPhase('error');
    }
  };

  const discard = async () => {
    try {
      if (phase === 'recording' || phase === 'paused') await recorder.stop();
    } catch {
      /* ignore */
    }
    await releaseMicrophone();
    onClose();
  };

  const canSave = (phase === 'recording' || phase === 'paused') && seconds > 0;

  return (
    <Sheet visible={visible} onClose={discard} title="Voice recording" scroll={false} maxHeight={0.6}>
      <View style={{ alignItems: 'center', gap: 18, paddingVertical: 8 }}>
        <Txt variant="display" style={{ fontSize: 44, lineHeight: 52, fontVariant: ['tabular-nums'] }}>
          {formatDuration(seconds)}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28 }}>
          {Array.from({ length: 24 }, (_, i) => {
            const level = phase === 'recording' ? 6 + Math.abs(Math.sin((now / 180 + i) * 0.9)) * 18 : 4;
            return <View key={i} style={{ width: 4, height: level, borderRadius: 2, backgroundColor: phase === 'recording' ? theme.colors.danger : theme.colors.border }} />;
          })}
        </View>
        {error ? (
          <Txt variant="label" tone="danger" align="center">
            {error}
          </Txt>
        ) : null}

        <Pressable
          onPress={phase === 'recording' ? pause : phase === 'paused' ? resume : phase === 'error' ? retry : undefined}
          disabled={phase === 'saving' || phase === 'starting'}
          accessibilityRole="button"
          accessibilityLabel={phase === 'recording' ? 'Pause recording' : phase === 'paused' ? 'Resume recording' : 'Start recording'}
          style={({ pressed }: { pressed: boolean }) => ({
            width: 84,
            height: 84,
            borderRadius: 42,
            backgroundColor: phase === 'recording' ? theme.colors.danger : theme.colors.accent,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed || phase === 'starting' ? 0.7 : 1,
          })}
        >
          <Feather name={phase === 'recording' ? 'pause' : phase === 'paused' ? 'play' : 'mic'} size={30} color="#FFFFFF" />
        </Pressable>
        <Txt variant="caption" tone={phase === 'recording' ? 'danger' : 'tertiary'}>
          {phase === 'starting'
            ? 'Starting the microphone…'
            : phase === 'recording'
              ? 'Recording · tap to pause'
              : phase === 'paused'
                ? 'Paused · tap to resume'
                : phase === 'saving'
                  ? 'Saving…'
                  : 'Tap to try again'}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Discard" variant="ghost" onPress={discard} style={{ flex: 1 }} />
        <Button label="Save clip" icon="check" onPress={stopAndSave} disabled={!canSave} loading={phase === 'saving'} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}
