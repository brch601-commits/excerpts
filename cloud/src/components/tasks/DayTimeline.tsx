import { Feather } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { formatActualSpan, formatSlot, formatStartDelta, type TaskTiming } from '@/services/timeline';
import { useTheme } from '@/theme/ThemeProvider';
import { formatAllocation, formatDurationHuman } from '@/utils/format';

/**
 * Planned vs actual, one row per task: the slot you set out to keep
 * (start time + allocation) above what really happened (first timer start,
 * finish, minutes of focus). Used in the day summary and the wrap-up.
 */
export function DayTimeline({ rows, compact }: { rows: TaskTiming[]; compact?: boolean }) {
  const theme = useTheme();
  if (rows.length === 0) {
    return (
      <Txt variant="caption" tone="tertiary">
        No tasks on this day.
      </Txt>
    );
  }
  return (
    <View style={{ gap: compact ? 6 : 10 }}>
      {rows.map((r) => {
        const over = r.task.allocated_seconds > 0 && r.focusedSeconds > r.task.allocated_seconds;
        const icon = r.status === 'done' ? 'check-circle' : r.status === 'running' ? 'play-circle' : r.status === 'paused' ? 'pause-circle' : 'circle';
        const iconColor = r.status === 'done' ? theme.colors.success : r.status === 'running' ? theme.colors.accentStrong : theme.colors.textTertiary;
        const delta = formatStartDelta(r.startDeltaMinutes);
        return (
          <View key={r.task.id} style={{ flexDirection: 'row', gap: 10, paddingVertical: compact ? 4 : 8, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
            <Feather name={icon} size={16} color={iconColor} style={{ marginTop: 2 }} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="label" numberOfLines={1} tone={r.status === 'done' ? 'primary' : 'secondary'}>
                {r.task.title}
              </Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 }}>
                <Txt variant="caption" tone="tertiary" style={{ fontVariant: ['tabular-nums'] }}>
                  Planned: {r.plannedStart ? formatSlot(r.plannedStart, r.plannedEnd) : r.task.allocated_seconds > 0 ? `${formatAllocation(r.task.allocated_seconds)}, no start time` : 'no slot'}
                </Txt>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 10 }}>
                <Txt variant="caption" tone={over ? 'danger' : 'secondary'} style={{ fontVariant: ['tabular-nums'] }}>
                  Actual: {formatActualSpan(r)}
                  {r.focusedSeconds > 0 ? ` · ${formatDurationHuman(r.focusedSeconds)} focused` : ''}
                </Txt>
                {delta ? (
                  <Txt variant="caption" tone={r.startDeltaMinutes !== null && r.startDeltaMinutes > 5 ? 'danger' : 'tertiary'}>
                    {delta}
                  </Txt>
                ) : null}
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}
