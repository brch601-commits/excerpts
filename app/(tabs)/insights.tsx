import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { BarChart } from '@/components/charts/BarChart';
import { LineChart } from '@/components/charts/LineChart';
import { ProgressRing } from '@/components/charts/ProgressRing';
import { CATEGORY_ICONS } from '@/components/money/ExpenseRow';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { IconTile } from '@/components/ui/IconTile';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { useAsyncData } from '@/hooks/useAsyncData';
import { RANGE_LABELS, resolveRange, summarizeRange, type RangeKey } from '@/services/analytics';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { WEEKDAY_SHORT, fromDateKey, relativeDayLabel } from '@/utils/dates';
import { formatDurationHuman, formatMoney, formatPercent } from '@/utils/format';

const RANGES: RangeKey[] = ['this_week', 'last_7', 'month', 'all_time'];

export default function InsightsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { settings, today } = useApp();
  const [range, setRange] = useState<RangeKey>('this_week');

  const { data } = useAsyncData(async () => {
    const resolved = await resolveRange(db, range, today);
    return summarizeRange(db, resolved, settings);
  }, [range, settings.default_daily_budget]);

  const currency = settings.currency_code;
  const days = data?.days ?? [];
  const short = days.length <= 14;

  const label = (date: string) => {
    const d = fromDateKey(date);
    return short ? WEEKDAY_SHORT[(d.getDay() + 6) % 7].slice(0, 2) : `${d.getDate()}`;
  };

  const completionSeries = days.map((d) => ({ label: label(d.date), value: d.completion_pct, highlight: d.date === today }));
  const timeSeries = days.map((d) => ({
    label: label(d.date),
    value: Math.max(0, d.time_spent_seconds - d.overtime_seconds) / 60,
    stacked: d.overtime_seconds / 60,
    highlight: d.date === today,
  }));
  const spendSeries = days.map((d) => ({ label: label(d.date), value: d.spent_amount, highlight: d.date === today }));
  const budgetMax = Math.max(0, ...days.map((d) => d.budget_amount ?? 0));

  const summaryTile = (icon: string, title: string, value: string, sub: string, ring?: number | null, danger?: boolean) => (
    <Card style={{ flex: 1 }} padding={14}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <IconTile name={icon} size={38} iconSize={15} />
        {ring !== undefined ? <ProgressRing value={ring} size={38} strokeWidth={3} color={danger ? theme.colors.danger : undefined} label={ring === null ? '—' : `${Math.round(ring * 100)}%`} /> : null}
      </View>
      <Txt variant="caption" tone="secondary" style={{ marginTop: 12 }}>
        {title}
      </Txt>
      <Txt variant="heading" tone={danger ? 'danger' : 'primary'} numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Txt>
      <Txt variant="caption" tone="tertiary" numberOfLines={1}>
        {sub}
      </Txt>
    </Card>
  );

  const overBudget = data ? data.budgetedDays > 0 && data.spent > data.budgeted : false;

  return (
    <Screen tabBarInset>
      <View>
        <Txt variant="display">Insights</Txt>
        <Txt variant="label" tone="secondary">
          Completion, time, overtime and spending over time
        </Txt>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
        {RANGES.map((r) => (
          <Chip key={r} label={RANGE_LABELS[r]} selected={range === r} onPress={() => setRange(r)} />
        ))}
      </ScrollView>

      <View style={{ gap: theme.spacing.gridGap }}>
        <View style={{ flexDirection: 'row', gap: theme.spacing.gridGap }}>
          {summaryTile('calendar', 'Days tracked', `${data?.daysTracked ?? 0}`, range === 'all_time' ? `${data?.allTimeDaysTracked ?? 0} with any data` : `${days.length} days in range`)}
          {summaryTile('check-square', 'Task success', formatPercent(data?.completionPct ?? null), `${data?.completedTasks ?? 0} of ${data?.totalTasks ?? 0} tasks`, data?.completionPct === null || data?.completionPct === undefined ? null : data.completionPct / 100)}
        </View>
        <View style={{ flexDirection: 'row', gap: theme.spacing.gridGap }}>
          {summaryTile(
            'clock',
            'Time logged',
            formatDurationHuman(data?.timeSpentSeconds ?? 0),
            `${formatDurationHuman(data?.onTimeSeconds ?? 0)} on time · ${formatDurationHuman(data?.overtimeSeconds ?? 0)} over`,
            data && data.timeSpentSeconds > 0 ? data.onTimeSeconds / data.timeSpentSeconds : null,
            (data?.overtimeSeconds ?? 0) > 0,
          )}
          {summaryTile(
            'credit-card',
            'Spent',
            formatMoney(data?.spent ?? 0, currency, { compact: true }),
            data && data.budgetedDays > 0 ? `of ${formatMoney(data.budgeted, currency, { compact: true })} budgeted` : 'no budget set',
            data && data.budgeted > 0 ? Math.min(1, data.spent / data.budgeted) : null,
            overBudget,
          )}
        </View>
        <View style={{ flexDirection: 'row', gap: theme.spacing.gridGap }}>
          {summaryTile('star', 'Successful days', `${data?.successfulDays ?? 0}`, `${data?.reflectedDays ?? 0} evenings reflected`, data && data.reflectedDays > 0 ? data.successfulDays / data.reflectedDays : null)}
        </View>
      </View>

      <Card>
        <Txt variant="heading">Task completion %</Txt>
        <Txt variant="caption" tone="tertiary" style={{ marginBottom: 10 }}>
          Dashed line = your success threshold ({settings.success_threshold}%)
        </Txt>
        {short ? (
          <BarChart data={completionSeries.map((d) => ({ ...d, value: d.value ?? 0 }))} max={100} showValues formatValue={(v) => `${Math.round(v)}%`} />
        ) : (
          <LineChart data={completionSeries} max={100} reference={settings.success_threshold} />
        )}
      </Card>

      <Card>
        <Txt variant="heading">Time invested (minutes)</Txt>
        <Txt variant="caption" tone="tertiary" style={{ marginBottom: 10 }}>
          Purple = within allocation · red = overtime
        </Txt>
        <BarChart data={timeSeries} stackedColor={theme.colors.danger} showValues={short} formatValue={(v) => `${Math.round(v)}`} />
      </Card>

      <Card>
        <Txt variant="heading">Daily spending</Txt>
        <Txt variant="caption" tone="tertiary" style={{ marginBottom: 10 }}>
          {budgetMax > 0 ? `Scale capped at your highest budget (${formatMoney(budgetMax, currency, { compact: true })}) when spending stays within it` : 'Set a daily budget to compare against'}
        </Txt>
        <BarChart data={spendSeries} max={budgetMax} showValues={short} formatValue={(v) => formatMoney(v, currency, { compact: true })} />
      </Card>

      {data && data.categories.length > 0 ? (
        <Card>
          <Txt variant="heading" style={{ marginBottom: 10 }}>
            Where the money went
          </Txt>
          <View style={{ gap: 10 }}>
            {data.categories.map((c) => {
              const share = data.spent > 0 ? c.spent / data.spent : 0;
              return (
                <View key={c.category} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <IconTile name={CATEGORY_ICONS[c.category] ?? 'tag'} size={32} iconSize={13} background={theme.colors.surfaceAlt} bordered={false} />
                    <Txt variant="label" style={{ flex: 1 }}>
                      {c.category} · {c.count}
                    </Txt>
                    <Txt variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                      {formatMoney(c.spent, currency)}
                    </Txt>
                  </View>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.ringTrack }}>
                    <View style={{ width: `${Math.round(share * 100)}%`, height: 6, borderRadius: 3, backgroundColor: theme.colors.accent }} />
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      <View style={{ gap: 8 }}>
        <Txt variant="heading">Daily summaries</Txt>
        {days
          .slice()
          .reverse()
          .filter((d) => d.total_tasks > 0 || d.expense_count > 0 || d.time_spent_seconds > 0 || d.date === today)
          .slice(0, 14)
          .map((d) => (
            <Pressable
              key={d.date}
              onPress={() => router.push(`/day/${d.date}`)}
              accessibilityRole="button"
              style={({ pressed }: { pressed: boolean }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.cardSm,
                padding: 12,
                borderWidth: 1,
                borderColor: theme.colors.border,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <ProgressRing value={d.completion_pct === null ? null : d.completion_pct / 100} size={40} strokeWidth={3} label={formatPercent(d.completion_pct)} />
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{relativeDayLabel(d.date, today)}</Txt>
                <Txt variant="caption" tone={d.overtime_seconds > 0 ? 'danger' : 'tertiary'}>
                  {d.completed_tasks}/{d.total_tasks} tasks · {formatDurationHuman(d.time_spent_seconds)}
                  {d.overtime_seconds > 0 ? ` (+${formatDurationHuman(d.overtime_seconds)} over)` : ''} · {formatMoney(d.spent_amount, currency, { compact: true })}
                </Txt>
              </View>
              <Txt variant="label" tone="secondary">
                ›
              </Txt>
            </Pressable>
          ))}
      </View>

      <Card variant="navy" onPress={() => router.push('/fortress')}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="shield" size={20} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="heading" style={{ color: '#FFFFFF' }}>
              My Gratitude Fortress
            </Txt>
            <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.72)' }}>
              Month by month: every brick of gratitude, successful day, task, entry and expense in one list.
            </Txt>
          </View>
          <Feather name="chevron-right" size={18} color={theme.colors.navIcon} />
        </View>
      </Card>
    </Screen>
  );
}
