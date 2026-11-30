import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Modal, Pressable, View } from 'react-native';

import { Confetti } from '@/components/celebration/Confetti';
import { Button } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { hapticSuccess } from '@/services/haptics';
import { isPremiumActive } from '@/services/premium';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { Task } from '@/types';
import { formatDuration, formatDurationHuman } from '@/utils/format';

export interface CelebrationInput {
  task: Task;
  /** Seconds actually spent (including the segment that was just closed). */
  elapsedSeconds: number;
}

interface CelebrationContextValue {
  celebrate: (input: CelebrationInput) => void;
}

const CelebrationContext = createContext<CelebrationContextValue>({ celebrate: () => undefined });

/**
 * Renders the "Well done" pop-up with confetti whenever a task is completed.
 * Mounted once at the root so any screen can trigger it.
 */
export function CelebrationProvider({ children }: { children: React.ReactNode }) {
  const [current, setCurrent] = useState<CelebrationInput | null>(null);
  const [showUpsell, setShowUpsell] = useState(false);
  const { profile, settings, today, updateSettings } = useApp();
  const theme = useTheme();
  const router = useRouter();
  const scale = useRef(new Animated.Value(0.7)).current;

  const celebrate = useCallback(
    (input: CelebrationInput) => {
      hapticSuccess();
      const premium = isPremiumActive(settings, today);
      const upsell = !premium && settings.upsell_shown_date !== today;
      setShowUpsell(upsell);
      if (upsell) updateSettings({ upsell_shown_date: today }).catch(() => undefined);
      setCurrent(input);
    },
    [settings, today, updateSettings],
  );

  useEffect(() => {
    if (!current) return;
    scale.setValue(0.7);
    Animated.spring(scale, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }).start();
  }, [current, scale]);

  // Never let the pop-up outlive the fingerprint lock: close it when the app leaves the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') setCurrent(null);
    });
    return () => sub.remove();
  }, []);

  const value = useMemo(() => ({ celebrate }), [celebrate]);

  const name = profile?.display_name?.trim() || 'friend';
  const task = current?.task;
  const elapsed = current?.elapsedSeconds ?? 0;
  const allocated = task?.allocated_seconds ?? 0;
  const delta = allocated > 0 ? allocated - elapsed : 0;

  let detail = '';
  if (task) {
    if (allocated > 0 && delta >= 60) detail = `Finished in ${formatDurationHuman(elapsed)} — ${formatDurationHuman(delta)} under your ${formatDurationHuman(allocated)} allocation.`;
    else if (allocated > 0 && delta < 0) detail = `Finished in ${formatDurationHuman(elapsed)}, ${formatDuration(-delta)} over the allocation. Done is done.`;
    else if (allocated > 0) detail = `Finished right on your ${formatDurationHuman(allocated)} allocation.`;
    else if (elapsed > 0) detail = `${formatDurationHuman(elapsed)} of focused work logged.`;
    else detail = 'Another one off the list.';
  }

  return (
    <CelebrationContext.Provider value={value}>
      {children}
      <Modal visible={!!current} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setCurrent(null)}>
        <View style={{ flex: 1, backgroundColor: theme.colors.overlay, alignItems: 'center', justifyContent: 'center', padding: 28 }}>
          <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={() => setCurrent(null)} accessibilityLabel="Dismiss" />
          {current ? <Confetti /> : null}
          <Animated.View
            style={{
              transform: [{ scale }],
              width: '100%',
              backgroundColor: theme.colors.surface,
              borderRadius: 28,
              padding: 24,
              alignItems: 'center',
              gap: 12,
            }}
          >
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: theme.colors.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="check" size={40} color={theme.colors.onAccent} />
            </View>
            <Txt variant="display" align="center">
              Well done, {name}!
            </Txt>
            {task ? (
              <Txt variant="heading" align="center" numberOfLines={2}>
                {task.title}
              </Txt>
            ) : null}
            <Txt variant="body" tone="secondary" align="center">
              {detail}
            </Txt>
            <Button label="Keep going" size="lg" fullWidth onPress={() => setCurrent(null)} style={{ marginTop: 6 }} />
            {showUpsell ? (
              <Pressable
                onPress={() => {
                  setCurrent(null);
                  router.push('/pricing');
                }}
                accessibilityRole="button"
                style={({ pressed }: { pressed: boolean }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingVertical: 10,
                  paddingHorizontal: 14,
                  borderRadius: 16,
                  backgroundColor: theme.colors.surfaceTint,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Feather name="upload-cloud" size={15} color={theme.colors.accentStrong} />
                <Txt variant="label" tone="inherit" style={{ color: theme.colors.chipText }}>
                  Keep wins like this on every device · Plus
                </Txt>
              </Pressable>
            ) : null}
          </Animated.View>
        </View>
      </Modal>
    </CelebrationContext.Provider>
  );
}

export function useCelebration(): CelebrationContextValue {
  return useContext(CelebrationContext);
}
