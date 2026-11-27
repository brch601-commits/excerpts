import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { TimerBadge } from '@/components/tasks/TimerBadge';
import { Txt } from '@/components/ui/Typography';
import { hapticSuccess } from '@/services/haptics';
import { computeTimerSnapshot } from '@/services/timers';
import { useTheme } from '@/theme/ThemeProvider';
import type { Task } from '@/types';
import { formatClock } from '@/utils/dates';
import { formatAllocation, formatDuration } from '@/utils/format';

interface TaskRowProps {
  task: Task;
  now: number;
  onToggleComplete: () => void;
  onToggleTimer: () => void;
  onOpenMenu: () => void;
  onPress: () => void;
}

export function TaskRow({ task, now, onToggleComplete, onToggleTimer, onOpenMenu, onPress }: TaskRowProps) {
  const theme = useTheme();
  const done = task.is_completed === 1;
  const snap = computeTimerSnapshot(task, now);

  const meta: string[] = [];
  if (task.allocated_seconds > 0) meta.push(`Allocated ${formatAllocation(task.allocated_seconds)}`);
  else meta.push('Stopwatch');
  if (task.reminder_at) meta.push(`Alarm ${formatClock(task.reminder_at)}`);
  if (done && task.overtime_seconds > 0) meta.push(`Over by ${formatDuration(task.overtime_seconds)}`);

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onOpenMenu}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={task.title}
      style={({ pressed }: { pressed: boolean }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.cardSm,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderWidth: 1,
        borderColor: snap.isOvertime && !done ? theme.colors.danger : theme.colors.border,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Pressable
        onPress={() => {
          if (!done) hapticSuccess();
          onToggleComplete();
        }}
        hitSlop={10}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={done ? 'Mark incomplete' : 'Mark complete'}
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          borderWidth: 2,
          borderColor: done ? theme.colors.accent : theme.colors.textTertiary,
          backgroundColor: done ? theme.colors.accent : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {done ? <Feather name="check" size={15} color={theme.colors.onAccent} /> : null}
      </Pressable>

      <View style={{ flex: 1, gap: 3 }}>
        <Txt
          variant="bodyStrong"
          numberOfLines={2}
          tone={done ? 'tertiary' : 'primary'}
          style={done ? { textDecorationLine: 'line-through' } : undefined}
        >
          {task.title}
        </Txt>
        <Txt variant="caption" tone={snap.isOvertime && !done ? 'danger' : 'tertiary'} numberOfLines={1}>
          {snap.isOvertime && !done ? `Over allocation · ${meta.join(' · ')}` : meta.join(' · ')}
        </Txt>
      </View>

      <TimerBadge task={task} now={now} onPress={onToggleTimer} onLongPress={onOpenMenu} />
    </Pressable>
  );
}
