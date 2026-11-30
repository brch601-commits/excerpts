import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { MetricCard } from '@/components/dashboard/MetricCard';
import { QuickActions } from '@/components/dashboard/QuickActions';
import { FortressNudge } from '@/components/dashboard/FortressNudge';
import { QuoteCard } from '@/components/dashboard/QuoteCard';
import { SyncPill } from '@/components/dashboard/SyncPill';
import { newBlock } from '@/components/editor/BlockEditor';
import { RunningTaskBanner } from '@/components/tasks/RunningTaskBanner';
import { TaskDetailSheet } from '@/components/tasks/TaskDetailSheet';
import { TaskForm } from '@/components/tasks/TaskForm';
import { TaskRow } from '@/components/tasks/TaskRow';
import { IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { OptionsSheet } from '@/components/ui/OptionsSheet';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { gratitudeByDateRange } from '@/db/repositories/gratitude';
import { addEntry } from '@/db/repositories/journal';
import { createNote } from '@/db/repositories/notes';
import { listTasksForDate } from '@/db/repositories/tasks';
import { useAsyncData } from '@/hooks/useAsyncData';
import { useTaskActions } from '@/hooks/useTaskActions';
import { useTicker } from '@/hooks/useTicker';
import { dayStats } from '@/services/analytics';
import { fortressDueMonth } from '@/services/fortress';
import { getTodaysQuote } from '@/services/quoteRotation';
import { computeTimerSnapshot } from '@/services/timers';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { Task } from '@/types';
import { addDays, formatDayLong, startOfWeek } from '@/utils/dates';
import { formatDurationHuman, formatMoney, greetingForHour, initials } from '@/utils/format';

export default function HomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { profile, settings, today, bumpData } = useApp();
  const actions = useTaskActions();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [menuTask, setMenuTask] = useState<Task | null>(null);

  const { data } = useAsyncData(async () => {
    const weekStart = startOfWeek(today);
    const [quote, tasks, stats, gratitude] = await Promise.all([
      getTodaysQuote(db, today),
      listTasksForDate(db, today),
      dayStats(db, today, settings),
      gratitudeByDateRange(db, weekStart, addDays(weekStart, 6)),
    ]);
    return {
      quote,
      tasks,
      stats,
      successfulThisWeek: gratitude.filter((g) => g.was_successful_day === 1).length,
      reflectedToday: gratitude.some((g) => g.date === today),
    };
  }, [settings.default_daily_budget]);

  const tasks = data?.tasks ?? [];
  const running = tasks.find((t) => t.active_timer_started_at !== null);
  const now = useTicker(!!running);
  const runningSnap = running ? computeTimerSnapshot(running, now) : null;
  const detail = detailId === null ? null : tasks.find((t) => t.id === detailId) ?? null;

  const saveQuoteToNote = async () => {
    if (!data?.quote) return;
    const note = await createNote(db, {
      folder_id: null,
      title: `Quote · ${data.quote.author}`,
      blocks: [newBlock('h2', `“${data.quote.text}”`), newBlock('body', `— ${data.quote.author}`)],
    });
    bumpData();
    router.push(`/note/${note.id}`);
  };

  const saveQuoteToJournal = async () => {
    if (!data?.quote) return;
    await addEntry(db, today, `“${data.quote.text}” — ${data.quote.author}`);
    bumpData();
    router.push(`/journal/${today}`);
  };

  const newNote = async () => {
    const note = await createNote(db, { folder_id: null, blocks: [newBlock('body')] });
    bumpData();
    router.push(`/note/${note.id}`);
  };

  const stats = data?.stats;
  const completionPct = stats?.completion_pct ?? null;
  const completed = stats?.completed_tasks ?? 0;
  const total = stats?.total_tasks ?? 0;
  const spent = stats?.spent_amount ?? 0;
  const budget = stats?.budget_amount ?? null;
  const budgetRatio = budget && budget > 0 ? spent / budget : null;
  const timeSpent = stats?.time_spent_seconds ?? 0;
  const allocated = stats?.allocated_seconds ?? 0;
  const liveSpent = timeSpent + (running && runningSnap ? runningSnap.elapsed - running.time_spent_seconds : 0);
  const focusRatio = allocated > 0 ? Math.min(1, liveSpent / allocated) : null;
  const successful = data?.successfulThisWeek ?? 0;
  const dueMonth = fortressDueMonth(today);
  const fortressMonth = dueMonth && settings.fortress_seen_month < dueMonth ? dueMonth : null;
  const name = profile?.display_name?.trim() || 'there';
  const hour = new Date().getHours();

  return (
    <Screen tabBarInset>
      {/* Header row: grid menu · bell · avatar (reference layout) */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <IconButton icon="grid" onPress={() => router.push('/fortress')} accessibilityLabel="My Gratitude Fortress" />
          <IconButton icon="users" onPress={() => router.push('/partners')} accessibilityLabel="Accountability partners" />
          <SyncPill />
        </View>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <IconButton icon="bell" onPress={() => router.push('/settings')} accessibilityLabel="Reminders" />
          <Pressable
            onPress={() => router.push('/settings')}
            accessibilityRole="button"
            accessibilityLabel="Profile"
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.navPill, alignItems: 'center', justifyContent: 'center' }}
          >
            <Txt variant="label" tone="inherit" style={{ color: theme.colors.navIcon }}>
              {initials(name)}
            </Txt>
          </Pressable>
        </View>
      </View>

      {/* Title + subtitle + right pill */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="display" numberOfLines={1}>
            Hello, {name}
          </Txt>
          <Txt variant="label" tone="secondary">
            {greetingForHour(hour)} · {formatDayLong(today)}
          </Txt>
        </View>
        <Chip
          label={data?.reflectedToday ? 'Reflected' : 'Wrap up'}
          icon={data?.reflectedToday ? 'check' : 'moon'}
          onPress={() => router.push({ pathname: '/wrap-up', params: { date: today } })}
        />
      </View>

      {running ? <RunningTaskBanner task={running} now={now} onPause={() => actions.toggleTimer(running)} onComplete={() => actions.completeNow(running)} /> : null}

      {fortressMonth ? <FortressNudge month={fortressMonth} today={today} onPress={() => router.push({ pathname: '/fortress/[month]', params: { month: fortressMonth } })} /> : null}

      <QuoteCard quote={data?.quote ?? null} onSaveToNote={saveQuoteToNote} onSaveToJournal={saveQuoteToJournal} />

      {/* 2x2 metric grid */}
      <View style={{ gap: theme.spacing.gridGap }}>
        <View style={{ flexDirection: 'row', gap: theme.spacing.gridGap }}>
          <MetricCard
            icon="check-square"
            label="Tasks today"
            value={`${completed}`}
            unit={`/ ${total} done`}
            ring={completionPct === null ? null : completionPct / 100}
            ringLabel={completionPct === null ? '—' : `${Math.round(completionPct)}%`}
            onPress={() => router.push('/(tabs)/calendar')}
          />
          <MetricCard
            icon="clock"
            label={running && runningSnap ? (runningSnap.isOvertime ? 'Overtime' : 'Running now') : 'Focus time'}
            value={running && runningSnap ? runningSnap.display : formatDurationHuman(liveSpent)}
            unit={running ? running.title.slice(0, 14) : allocated > 0 ? `of ${formatDurationHuman(allocated)}` : 'today'}
            ring={focusRatio}
            ringLabel={focusRatio === null ? '∞' : `${Math.round(focusRatio * 100)}%`}
            tint
            danger={!!runningSnap?.isOvertime}
            onPress={() => router.push('/(tabs)/calendar')}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: theme.spacing.gridGap }}>
          <MetricCard
            icon="credit-card"
            label="Spent today"
            value={formatMoney(spent, settings.currency_code, { compact: true })}
            unit={budget !== null ? `/ ${formatMoney(budget, settings.currency_code, { compact: true })}` : 'no budget'}
            ring={budgetRatio === null ? null : Math.min(1, budgetRatio)}
            ringLabel={budgetRatio === null ? '—' : `${Math.round(budgetRatio * 100)}%`}
            danger={budgetRatio !== null && budgetRatio > 1}
            onPress={() => router.push('/(tabs)/money')}
          />
          <MetricCard
            icon="star"
            label="Successful days"
            value={`${successful}`}
            unit="this week"
            ring={successful / 7}
            ringLabel={`${successful}/7`}
            onPress={() => router.push('/(tabs)/insights')}
          />
        </View>
      </View>

      <View style={{ gap: 10 }}>
        <Txt variant="heading">Quick Actions</Txt>
        <QuickActions
          actions={[
            { key: 'task', icon: 'plus', label: 'Task', primary: true, onPress: () => { setEditing(null); setFormOpen(true); } },
            { key: 'note', icon: 'edit-3', label: 'Note', onPress: newNote },
            { key: 'journal', icon: 'book-open', label: 'Journal', onPress: () => router.push(`/journal/${today}`) },
            { key: 'expense', icon: 'plus-circle', label: 'Expense', onPress: () => router.push({ pathname: '/(tabs)/money', params: { add: '1' } }) },
          ]}
        />
      </View>

      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Txt variant="heading">Today's Tasks</Txt>
          <Pressable onPress={() => router.push('/(tabs)/calendar')} accessibilityRole="button">
            <Txt variant="label" tone="secondary">
              View All
            </Txt>
          </Pressable>
        </View>
        {tasks.length === 0 ? (
          <EmptyState
            icon="check-square"
            title="No tasks yet today"
            body="Add one, give it a time allocation and tap the badge to start."
            actionLabel="Add task"
            onAction={() => { setEditing(null); setFormOpen(true); }}
            compact
          />
        ) : (
          <View style={{ gap: 8 }}>
            {tasks.slice(0, 5).map((task) => (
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
            {tasks.length > 5 ? (
              <Txt variant="caption" tone="tertiary" align="center">
                +{tasks.length - 5} more in Calendar
              </Txt>
            ) : null}
          </View>
        )}
      </View>

      <TaskForm visible={formOpen} onClose={() => setFormOpen(false)} onSaved={() => bumpData()} date={today} task={editing} />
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
        options={menuTask ? actions.menuOptions(menuTask, { onEdit: () => { setEditing(menuTask); setFormOpen(true); } }) : []}
      />
    </Screen>
  );
}
