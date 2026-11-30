import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React from 'react';
import { View } from 'react-native';

import { ProgressRing } from '@/components/charts/ProgressRing';
import { CATEGORY_ICONS } from '@/components/money/ExpenseRow';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { IconTile } from '@/components/ui/IconTile';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { getGratitude } from '@/db/repositories/gratitude';
import { listExpenses } from '@/db/repositories/money';
import { listTasksForDate } from '@/db/repositories/tasks';
import { useAsyncData } from '@/hooks/useAsyncData';
import { dayStats } from '@/services/analytics';
import { evaluateDay } from '@/services/dayEvaluation';
import { computeTimerSnapshot } from '@/services/timers';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey } from '@/types';
import { formatDayLong, isValidDateKey, relativeDayLabel } from '@/utils/dates';
import { formatAllocation, formatDuration, formatDurationHuman, formatMoney, formatPercent } from '@/utils/format';

export default function DaySummaryScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { settings, today, profile } = useApp();
  const params = useLocalSearchParams<{ date: string }>();
  const date: DateKey = params.date && isValidDateKey(params.date) ? params.date : today;

  const { data } = useAsyncData(async () => {
    const [stats, tasks, expenses, gratitude] = await Promise.all([dayStats(db, date, settings), listTasksForDate(db, date), listExpenses(db, date), getGratitude(db, date)]);
    return { stats, tasks, expenses, gratitude };
  }, [date, settings.default_daily_budget]);

  const currency = settings.currency_code;
  const stats = data?.stats;
  const verdict = stats ? evaluateDay(stats, settings, profile?.display_name ?? '') : null;
  const budgetRatio = stats && stats.budget_amount ? stats.spent_amount / stats.budget_amount : null;

  const line = (label: string, value: string, danger?: boolean) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
      <Txt variant="label" tone="secondary">
        {label}
      </Txt>
      <Txt variant="label" tone={danger ? 'danger' : 'primary'} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Txt>
    </View>
  );

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <Button label="Open journal" icon="book-open" size="sm" variant="secondary" onPress={() => router.push(`/journal/${date}`)} />
      </View>
      <View>
        <Txt variant="micro" tone="secondary">
          DAILY SUMMARY · {relativeDayLabel(date, today).toUpperCase()}
        </Txt>
        <Txt variant="display">{formatDayLong(date)}</Txt>
      </View>

      {stats ? (
        <Card variant={verdict?.success ? 'tint' : 'surface'}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <ProgressRing value={stats.completion_pct === null ? null : stats.completion_pct / 100} size={84} strokeWidth={7} label={formatPercent(stats.completion_pct)} labelVariant="heading" color={verdict?.success ? theme.colors.ringDark : undefined} trackColor={verdict?.success ? theme.colors.surfaceTintStrong : undefined} />
            <View style={{ flex: 1, gap: 4 }}>
              <Txt variant="heading">{stats.total_tasks === 0 ? 'No tasks planned' : `${stats.completed_tasks} of ${stats.total_tasks} tasks accomplished`}</Txt>
              <Txt variant="label" tone="secondary">
                {data?.gratitude ? (data.gratitude.was_successful_day ? 'Logged as a successful day' : 'Reflected on, below the success bar') : `Success bar: ${settings.success_threshold}% of tasks${settings.success_requires_budget ? ' and within budget' : ''}`}
              </Txt>
            </View>
          </View>
        </Card>
      ) : null}

      <Card>
        <Txt variant="heading" style={{ marginBottom: 6 }}>
          Time
        </Txt>
        {line('Allocated', formatDurationHuman(stats?.allocated_seconds ?? 0))}
        {line('Actual', formatDurationHuman(stats?.time_spent_seconds ?? 0))}
        {line('Overtime logged', stats && stats.overtime_seconds > 0 ? `+${formatDuration(stats.overtime_seconds)}` : 'None', !!stats && stats.overtime_seconds > 0)}
        {stats && stats.allocated_seconds > 0 ? <ProgressBar value={stats.time_spent_seconds / stats.allocated_seconds} /> : null}
        <View style={{ gap: 8, marginTop: 10 }}>
          {(data?.tasks ?? []).map((task) => {
            const snap = computeTimerSnapshot(task);
            const over = task.overtime_seconds > 0 || snap.isOvertime;
            return (
              <View key={task.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
                <Feather name={task.is_completed ? 'check-circle' : 'circle'} size={16} color={task.is_completed ? theme.colors.success : theme.colors.textTertiary} />
                <Txt variant="label" numberOfLines={1} style={{ flex: 1 }} tone={task.is_completed ? 'primary' : 'secondary'}>
                  {task.title}
                </Txt>
                <Txt variant="caption" tone={over ? 'danger' : 'tertiary'} style={{ fontVariant: ['tabular-nums'] }}>
                  {task.allocated_seconds > 0 ? `${formatAllocation(task.allocated_seconds)} → ` : ''}
                  {formatDuration(snap.elapsed)}
                  {over ? ` (+${formatDuration(Math.max(task.overtime_seconds, snap.overtime))})` : ''}
                </Txt>
              </View>
            );
          })}
        </View>
      </Card>

      <Card>
        <Txt variant="heading" style={{ marginBottom: 6 }}>
          Money
        </Txt>
        {line('Budget', stats?.budget_amount ? formatMoney(stats.budget_amount, currency) : 'Not set')}
        {line('Spent', formatMoney(stats?.spent_amount ?? 0, currency), budgetRatio !== null && budgetRatio > 1)}
        {stats?.budget_amount ? line(stats.spent_amount > stats.budget_amount ? 'Over by' : 'Remaining', formatMoney(Math.abs(stats.budget_amount - stats.spent_amount), currency), stats.spent_amount > stats.budget_amount) : null}
        {budgetRatio !== null ? <ProgressBar value={budgetRatio} /> : null}
        <View style={{ gap: 8, marginTop: 10 }}>
          {(data?.expenses ?? []).map((e) => (
            <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
              <IconTile name={CATEGORY_ICONS[e.category] ?? 'tag'} size={30} iconSize={13} background={theme.colors.surfaceAlt} bordered={false} />
              <View style={{ flex: 1 }}>
                <Txt variant="label" numberOfLines={1}>
                  {e.description || e.category}
                </Txt>
                <Txt variant="caption" tone="tertiary">
                  {e.category}
                </Txt>
              </View>
              <Txt variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                {formatMoney(e.amount, currency)}
              </Txt>
            </View>
          ))}
          {(data?.expenses ?? []).length === 0 ? (
            <Txt variant="caption" tone="tertiary">
              No expenses logged.
            </Txt>
          ) : null}
        </View>
      </Card>

      <Card variant="tint">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Feather name="star" size={14} color={theme.colors.accentStrong} />
          <Txt variant="micro" tone="secondary">
            GRATITUDE
          </Txt>
        </View>
        {data?.gratitude ? (
          <View style={{ gap: 6 }}>
            {[data.gratitude.item_1, data.gratitude.item_2, data.gratitude.item_3].map((item, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
                <Txt variant="bodyStrong" tone="accent">
                  {i + 1}.
                </Txt>
                <Txt variant="body" style={{ flex: 1 }}>
                  {item || '—'}
                </Txt>
              </View>
            ))}
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Txt variant="label" tone="secondary">
              No reflection yet for this day.
            </Txt>
            <Button label="Reflect on this day" icon="moon" size="sm" variant="navy" onPress={() => router.push({ pathname: '/wrap-up', params: { date } })} />
          </View>
        )}
      </Card>
    </Screen>
  );
}
