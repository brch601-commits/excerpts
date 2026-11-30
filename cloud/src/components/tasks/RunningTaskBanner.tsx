import React from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Txt } from '@/components/ui/Typography';
import { computeTimerSnapshot } from '@/services/timers';
import { useTheme } from '@/theme/ThemeProvider';
import type { Task } from '@/types';
import { formatAllocation } from '@/utils/format';

interface RunningTaskBannerProps {
  task: Task;
  now: number;
  onPause: () => void;
  onComplete: () => void;
}

/**
 * Shown while a timer runs: the live countdown (red in overtime), a Pause
 * button and a "Task completed" button for finishing before the time is up.
 */
export function RunningTaskBanner({ task, now, onPause, onComplete }: RunningTaskBannerProps) {
  const theme = useTheme();
  const snap = computeTimerSnapshot(task, now);
  const over = snap.isOvertime;
  return (
    <Card variant={over ? 'surface' : 'navy'} padding={16} style={over ? { borderWidth: 1.5, borderColor: theme.colors.danger } : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: over ? theme.colors.danger : theme.colors.navActiveBg, opacity: now % 2000 < 1000 ? 1 : 0.35 }} />
            <Txt variant="micro" tone="inherit" style={{ color: over ? theme.colors.danger : theme.colors.navActiveBg }}>
              {over ? 'OVER ALLOCATED TIME' : snap.mode === 'stopwatch' ? 'STOPWATCH RUNNING' : 'COUNTDOWN RUNNING'}
            </Txt>
          </View>
          <Txt variant="heading" numberOfLines={1} tone="inherit" style={{ color: over ? theme.colors.text : theme.colors.navIcon, marginTop: 2 }}>
            {task.title}
          </Txt>
          <Txt variant="caption" tone="inherit" style={{ color: over ? theme.colors.textSecondary : 'rgba(243,242,247,0.7)' }}>
            {task.allocated_seconds > 0 ? `Allocated ${formatAllocation(task.allocated_seconds)}` : 'No allocation'}
          </Txt>
        </View>
        <Txt variant="display" tone="inherit" style={{ color: over ? theme.colors.danger : theme.colors.navIcon, fontVariant: ['tabular-nums'], fontSize: 30 }}>
          {snap.display}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
        <Button label="Pause" icon="pause" variant={over ? 'ghost' : 'secondary'} onPress={onPause} style={{ flex: 1 }} />
        <Button label="Task completed" icon="check" onPress={onComplete} style={{ flex: 1.4 }} />
      </View>
    </Card>
  );
}
