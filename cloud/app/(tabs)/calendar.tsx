import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { MonthCalendar, WeekStrip, type DaySuccess } from '@/components/calendar/MonthCalendar';
import { RunningTaskBanner } from '@/components/tasks/RunningTaskBanner';
import { TaskDetailSheet } from '@/components/tasks/TaskDetailSheet';
import { TaskForm } from '@/components/tasks/TaskForm';
import { TaskRow } from '@/components/tasks/TaskRow';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip, Segmented } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { OptionsSheet } from '@/components/ui/OptionsSheet';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { completionByDateRange, getRunningTask, listTasksForDate } from '@/db/repositories/tasks';
import { useAsyncData } from '@/hooks/useAsyncData';
import { useTaskActions } from '@/hooks/useTaskActions';
import { useTicker } from '@/hooks/useTicker';
import { computeTimerSnapshot } from '@/services/timers';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey, Task } from '@/types';
import { addDays, endOfMonth, isValidDateKey, relativeDayLabel, startOfMonth, startOfWeek } from '@/utils/dates';
import { formatDuration, formatDurationHuman, formatPercent, safePercent } from '@/utils/format';

type ViewMode = 'month' | 'week';

export default function CalendarScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { today, bumpData } = useApp();
  const params = useLocalSearchParams<{ date?: string; plan?: string }>();
  const actions = useTaskActions();

  const [selected, setSelected] = useState<DateKey>(today);
  const [monthKey, setMonthKey] = useState<DateKey>(startOfMonth(today));
  const [mode, setMode] = useState<ViewMode>('month');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [menuTask, setMenuTask] = useState<Task | null>(null);

  // Deep link from a notification tap: /calendar?date=YYYY-MM-DD[&plan=1]
  useEffect(() => {
    if (params.date && isValidDateKey(params.date)) {
      setSelected(params.date);
      setMonthKey(startOfMonth(params.date));
      if (params.plan === '1') {
        // The morning prompt lands straight in "add a task" for today.
        setEditing(null);
        setFormOpen(true);
      }
    }
  }, [params.date, params.plan]);

  const range = useMemo(() => {
    if (mode === 'week') {
      const ws = startOfWeek(selected);
      return { from: ws, to: addDays(ws, 6) };
    }
    // Month grid shows leading/trailing days too.
    return { from: addDays(startOfMonth(monthKey), -7), to: addDays(endOfMonth(monthKey), 7) };
  }, [mode, selected, monthKey]);

  const { data } = useAsyncData(async () => {
    const [tasks, completion, runningTask] = await Promise.all([
      listTasksForDate(db, selected),
      completionByDateRange(db, range.from, range.to),
      getRunningTask(db),
    ]);
    const successByDate = new Map<DateKey, DaySuccess>();
    completion.forEach((r) => successByDate.set(r.date, { total: r.total, completed: r.completed }));
    return { tasks, successByDate, runningTask };
  }, [selected, range.from, range.to]);

  const tasks = data?.tasks ?? [];
  const runningTask = data?.runningTask ?? null;
  const running = runningTask !== null;
  const now = useTicker(running);
  const detail = detailId === null ? null : tasks.find((t) => t.id === detailId) ?? null;

  const completed = tasks.filter((t) => t.is_completed === 1).length;
  const pct = safePercent(completed, tasks.length);
  const spent = tasks.reduce((acc, t) => acc + computeTimerSnapshot(t, now).elapsed, 0);
  const overtime = tasks.reduce((acc, t) => acc + computeTimerSnapshot(t, now).overtime, 0);

  const selectDate = (d: DateKey) => {
    setSelected(d);
    if (!d.startsWith(monthKey.slice(0, 7))) setMonthKey(startOfMonth(d));
  };

  return (
    <Screen tabBarInset>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <Txt variant="display">Calendar</Txt>
          <Txt variant="label" tone="secondary">
            Tap any day to plan, time and review it
          </Txt>
        </View>
        <IconButton icon="calendar" onPress={() => { selectDate(today); setMonthKey(startOfMonth(today)); }} accessibilityLabel="Jump to today" />
      </View>

      {runningTask ? (
        <RunningTaskBanner task={runningTask} now={now} onPause={() => actions.toggleTimer(runningTask)} onComplete={() => actions.completeNow(runningTask)} />
      ) : null}

      <Segmented
        options={[
          { key: 'month', label: 'Month' },
          { key: 'week', label: 'Week' },
        ]}
        value={mode}
        onChange={setMode}
      />

      <Card padding={14}>
        {mode === 'month' ? (
          <MonthCalendar monthKey={monthKey} selected={selected} today={today} successByDate={data?.successByDate ?? new Map()} onSelect={selectDate} onChangeMonth={(m) => setMonthKey(startOfMonth(m))} />
        ) : (
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <IconButton icon="chevron-left" size={36} onPress={() => selectDate(addDays(selected, -7))} accessibilityLabel="Previous week" />
              <Txt variant="heading">Week of {relativeDayLabel(startOfWeek(selected), today)}</Txt>
              <IconButton icon="chevron-right" size={36} onPress={() => selectDate(addDays(selected, 7))} accessibilityLabel="Next week" />
            </View>
            <WeekStrip weekStart={startOfWeek(selected)} selected={selected} today={today} successByDate={data?.successByDate ?? new Map()} onSelect={selectDate} />
          </View>
        )}
      </Card>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="title">{relativeDayLabel(selected, today)}</Txt>
          <Txt variant="caption" tone={overtime > 0 ? 'danger' : 'tertiary'}>
            {tasks.length === 0
              ? 'Nothing planned'
              : `${completed}/${tasks.length} done · ${formatPercent(pct)} · ${formatDurationHuman(spent)} logged${overtime > 0 ? ` · +${formatDuration(overtime)} over` : ''}`}
          </Txt>
        </View>
        <Chip label="Summary" icon="pie-chart" small onPress={() => router.push(`/day/${selected}`)} />
      </View>

      {tasks.length === 0 ? (
        <EmptyState icon="plus-circle" title="Plan this day" body="Add tasks with a time allocation. Tap the badge beside a task to start its countdown." actionLabel="Add task" onAction={() => { setEditing(null); setFormOpen(true); }} compact />
      ) : (
        <View style={{ gap: 8 }}>
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              now={now}
              onToggleComplete={() => actions.toggleComplete(task)}
              onToggleTimer={() => actions.toggleTimer(task)}
              onComplete={() => actions.completeNow(task)}
              onOpenMenu={() => setMenuTask(task)}
              onPress={() => setDetailId(task.id)}
            />
          ))}
        </View>
      )}

      <Button label="Add task" icon="plus" onPress={() => { setEditing(null); setFormOpen(true); }} variant={tasks.length === 0 ? 'secondary' : 'primary'} fullWidth />

      <Txt variant="caption" tone="tertiary" align="center" style={{ marginTop: -4 }}>
        Long-press a task to reorder, switch timer mode, reset or delete.
      </Txt>

      <TaskForm visible={formOpen} onClose={() => setFormOpen(false)} onSaved={() => bumpData()} date={selected} task={editing} />
      <TaskDetailSheet
        task={detail}
        now={now}
        onClose={() => setDetailId(null)}
        onEdit={() => { if (detail) { setEditing(detail); setDetailId(null); setFormOpen(true); } }}
        onToggleTimer={() => detail && actions.toggleTimer(detail)}
        onComplete={() => { if (detail) { setDetailId(null); actions.completeNow(detail); } }}
        onReset={() => detail && actions.reset(detail)}
        onSwitchMode={() => detail && actions.switchMode(detail)}
        onDelete={() => detail && actions.confirmDelete(detail, () => setDetailId(null))}
      />
      <OptionsSheet
        visible={!!menuTask}
        onClose={() => setMenuTask(null)}
        title={menuTask?.title}
        subtitle={menuTask ? `${relativeDayLabel(menuTask.date, today)}` : undefined}
        options={menuTask ? actions.menuOptions(menuTask, { onEdit: () => { setEditing(menuTask); setFormOpen(true); }, tasks }) : []}
      />
      <View style={{ height: 0, backgroundColor: theme.colors.border }} />
    </Screen>
  );
}
