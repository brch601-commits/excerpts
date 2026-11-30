import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { hapticMedium } from '@/services/haptics';
import { computeTimerSnapshot } from '@/services/timers';
import { useTheme } from '@/theme/ThemeProvider';
import type { Task } from '@/types';
import { formatDuration } from '@/utils/format';

interface TimerBadgeProps {
  task: Task;
  now: number;
  onPress: () => void;
  onLongPress: () => void;
  disabled?: boolean;
}

/**
 * The inline allocated-time pill. One tap starts/pauses; it counts down live
 * and turns red with "+mm:ss" once the allocation is exceeded.
 */
export function TimerBadge({ task, now, onPress, onLongPress, disabled }: TimerBadgeProps) {
  const theme = useTheme();
  const snap = computeTimerSnapshot(task, now);
  const done = task.is_completed === 1;

  let bg = theme.colors.surfaceAlt;
  let fg = theme.colors.text;
  let border = theme.colors.border;
  let icon: string | null = snap.mode === 'stopwatch' ? 'clock' : 'play';

  if (done) {
    bg = theme.colors.surfaceAlt;
    fg = theme.colors.textTertiary;
    icon = 'check';
  } else if (snap.isOvertime) {
    bg = theme.colors.dangerSoft;
    fg = theme.colors.danger;
    border = theme.colors.danger;
    icon = snap.running ? 'pause' : 'alert-circle';
  } else if (snap.running) {
    bg = theme.colors.accent;
    fg = theme.colors.onAccent;
    border = theme.colors.accent;
    icon = 'pause';
  } else if (snap.started) {
    bg = theme.colors.chip;
    fg = theme.colors.chipText;
    border = theme.colors.chip;
    icon = 'play';
  }

  const text = done
    ? snap.elapsed > 0
      ? formatDuration(snap.elapsed)
      : '—'
    : snap.display;

  return (
    <Pressable
      disabled={disabled || done}
      onPress={() => {
        hapticMedium();
        onPress();
      }}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`Timer ${text}`}
      hitSlop={6}
      style={({ pressed }: { pressed: boolean }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 34,
        paddingHorizontal: 11,
        borderRadius: 17,
        backgroundColor: bg,
        borderWidth: 1.5,
        borderColor: border,
        opacity: pressed ? 0.7 : 1,
        minWidth: 86,
        justifyContent: 'center',
      })}
    >
      {icon ? <Feather name={icon} size={13} color={fg} /> : null}
      <Txt variant="mono" tone="inherit" style={{ color: fg }}>
        {text}
      </Txt>
      {snap.running && !snap.isOvertime ? (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: fg, opacity: now % 2000 < 1000 ? 1 : 0.35 }} />
      ) : null}
    </Pressable>
  );
}
