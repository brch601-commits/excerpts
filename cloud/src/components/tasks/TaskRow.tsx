import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { TimerBadge } from '@/components/tasks/TimerBadge';
import { Button } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { hapticSuccess } from '@/services/haptics';
import { computeTimerSnapshot } from '@/services/timers';
import { useTheme } from '@/theme/ThemeProvider';
import type { Task } from '@/types';
import { format12h, formatClock } from '@/utils/dates';
import { formatAllocation, formatDuration } from '@/utils/format';

interface TaskRowProps {
  task: Task;
  now: number;
  onToggleComplete: () => void;
  onToggleTimer: () => void;
  /** "Task completed" — finish now, even before the allocated time is up. */
  onComplete: () => void;
  onOpenMenu: () => void;
  onPress: () => void;
}

export function TaskRow({ task, now, onToggleComplete, onToggleTimer, onComplete, onOpenMenu, onPress }: TaskRowProps) {
  const theme = useTheme();
  const done = task.is_completed === 1;
  const snap = computeTimerSnapshot(task, now);
  const showActions = !done && snap.started;

  const meta: string[] = [];
  if (task.planned_start) meta.push(`At ${format12h(task.planned_start)}`);
  if (task.allocated_seconds > 0) meta.push(`Allocated ${formatAllocation(task.allocated_seconds)}`);
  else meta.push('Stopwatch');
  if (task.reminder_at) meta.push(`Alarm ${formatClock(task.reminder_at)}`);
  if (done && task.completed_at) meta.push(`Done ${formatClock(task.completed_at)}`);
  if (done && task.overtime_seconds > 0) meta.push(`Over by ${formatDuration(task.overtime_seconds)}`);
  if (task.joint_pair_id) meta.push('Joint');
  else if (task.shared_with_partner) meta.push('Shared');
  if (done && task.completed_by) meta.push(`Ticked by ${task.completed_by}`);

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onOpenMenu}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={task.title}
      style={({ pressed }: { pressed: boolean }) => ({
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.cardSm,
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderWidth: snap.running ? 1.5 : 1,
        borderColor: snap.isOvertime && !done ? theme.colors.danger : snap.running ? theme.colors.accent : theme.colors.border,
        opacity: pressed ? 0.85 : 1,
        gap: 10,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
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
      </View>

      {showActions ? (
        <View style={{ flexDirection: 'row', gap: 8, paddingLeft: 38 }}>
          <Button
            label={snap.running ? 'Pause' : 'Resume'}
            icon={snap.running ? 'pause' : 'play'}
            size="sm"
            variant="ghost"
            onPress={onToggleTimer}
            style={{ flex: 1 }}
          />
          <Button label="Task completed" icon="check" size="sm" onPress={onComplete} style={{ flex: 1.5 }} />
        </View>
      ) : null}
    </Pressable>
  );
}
