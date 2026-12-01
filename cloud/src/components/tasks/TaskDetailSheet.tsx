import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ProgressRing } from '@/components/charts/ProgressRing';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Typography';
import { listTimeLogs } from '@/db/repositories/tasks';
import { computeTimerSnapshot } from '@/services/timers';
import { useTheme } from '@/theme/ThemeProvider';
import type { Task, TaskTimeLog } from '@/types';
import { addMinutesToTime, buildTimeline, formatActualSpan, formatSlot } from '@/services/timeline';
import { formatClock } from '@/utils/dates';
import { formatAllocation, formatDuration, formatDurationHuman } from '@/utils/format';

interface TaskDetailSheetProps {
  task: Task | null;
  now: number;
  onClose: () => void;
  onEdit: () => void;
  onToggleTimer: () => void;
  onComplete: () => void;
  onReset: () => void;
  onSwitchMode: () => void;
  onDelete: () => void;
}

export function TaskDetailSheet({ task, now, onClose, onEdit, onToggleTimer, onComplete, onReset, onSwitchMode, onDelete }: TaskDetailSheetProps) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const [logs, setLogs] = useState<TaskTimeLog[]>([]);

  useEffect(() => {
    if (!task) return;
    let cancelled = false;
    listTimeLogs(db, task.id).then((rows) => {
      if (!cancelled) setLogs(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [db, task, task?.time_spent_seconds]);

  if (!task) return null;
  const snap = computeTimerSnapshot(task, now);
  const fraction = task.allocated_seconds > 0 ? Math.min(1, snap.elapsed / task.allocated_seconds) : null;
  const actualSpan = formatActualSpan(buildTimeline([task], logs, now)[0]);
  const done = task.is_completed === 1;

  const stat = (label: string, value: string, danger?: boolean) => (
    <View style={{ flex: 1 }}>
      <Txt variant="caption" tone="tertiary">
        {label}
      </Txt>
      <Txt variant="heading" tone={danger ? 'danger' : 'primary'} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Txt>
    </View>
  );

  return (
    <Sheet
      visible={!!task}
      onClose={onClose}
      title={task.title}
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label="Edit" icon="edit-2" variant="secondary" onPress={onEdit} style={{ flex: 1 }} />
          <Button label="Delete" icon="trash-2" variant="danger" onPress={onDelete} style={{ flex: 1 }} />
        </View>
      }
    >
      {task.notes ? (
        <Txt variant="body" tone="secondary" style={{ marginTop: -6 }}>
          {task.notes}
        </Txt>
      ) : null}

      <Card padding={16}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <ProgressRing
            value={fraction}
            size={74}
            strokeWidth={6}
            color={snap.isOvertime ? theme.colors.danger : theme.colors.accent}
            label={snap.isOvertime ? 'OVER' : fraction === null ? '∞' : `${Math.round(fraction * 100)}%`}
            labelVariant="label"
          />
          <View style={{ flex: 1, gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {stat('Allocated', task.allocated_seconds > 0 ? formatAllocation(task.allocated_seconds) : 'Open')}
              {stat('Actual', formatDuration(snap.elapsed))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {stat('Overtime', snap.overtime > 0 ? `+${formatDuration(snap.overtime)}` : '0:00', snap.overtime > 0)}
              {stat('Mode', snap.mode === 'countdown' ? 'Countdown' : 'Stopwatch')}
            </View>
          </View>
        </View>
        {!done ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <Button label="Task completed" icon="check" size="sm" onPress={onComplete} />
            <Button label={snap.running ? 'Pause' : snap.started ? 'Resume' : 'Start'} icon={snap.running ? 'pause' : 'play'} size="sm" variant="secondary" onPress={onToggleTimer} />
            {task.allocated_seconds > 0 ? (
              <Button label={snap.mode === 'countdown' ? 'Use stopwatch' : 'Use countdown'} icon="refresh-cw" size="sm" variant="ghost" onPress={onSwitchMode} />
            ) : null}
            <Button label="Reset" icon="rotate-ccw" size="sm" variant="ghost" onPress={onReset} disabled={!snap.started} />
          </View>
        ) : null}
      </Card>

      <View style={{ gap: 4 }}>
        <Txt variant="label" tone="secondary">
          Planned: {task.planned_start ? formatSlot(task.planned_start, task.allocated_seconds > 0 ? addMinutesToTime(task.planned_start, task.allocated_seconds / 60) : null) : 'no start time set'}
        </Txt>
        <Txt variant="label" tone="secondary">
          Actual: {actualSpan}
        </Txt>
        {task.reminder_at ? (
          <Txt variant="label" tone="secondary">
            Alarm set for {formatClock(task.reminder_at)}
          </Txt>
        ) : null}
      </View>

      <View style={{ gap: 8 }}>
        <Txt variant="heading">Sessions</Txt>
        {logs.length === 0 ? (
          <Txt variant="label" tone="tertiary">
            No time logged yet. Tap the badge beside the task to start.
          </Txt>
        ) : (
          logs
            .slice()
            .reverse()
            .map((log) => (
              <View
                key={log.id}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.input,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                }}
              >
                <View>
                  <Txt variant="label">
                    {formatClock(log.started_at)} – {formatClock(log.ended_at)}
                  </Txt>
                  <Txt variant="caption" tone="tertiary">
                    {log.mode === 'countdown' ? 'Countdown' : 'Stopwatch'}
                  </Txt>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                    {formatDurationHuman(log.duration_seconds)}
                  </Txt>
                  {log.overtime_seconds > 0 ? (
                    <Txt variant="caption" tone="danger">
                      +{formatDuration(log.overtime_seconds)} over
                    </Txt>
                  ) : null}
                </View>
              </View>
            ))
        )}
      </View>
    </Sheet>
  );
}
