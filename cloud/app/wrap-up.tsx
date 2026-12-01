import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';

import { ProgressRing } from '@/components/charts/ProgressRing';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { DayTimeline } from '@/components/tasks/DayTimeline';
import { getGratitude, saveGratitude } from '@/db/repositories/gratitude';
import { listTasksForDate, listTimeLogsForDate } from '@/db/repositories/tasks';
import { useAsyncData } from '@/hooks/useAsyncData';
import { dayStats } from '@/services/analytics';
import { evaluateDay, type DayVerdict } from '@/services/dayEvaluation';
import { hapticSuccess, hapticWarning } from '@/services/haptics';
import { buildTimeline } from '@/services/timeline';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey } from '@/types';
import { formatDayLong, isValidDateKey, relativeDayLabel } from '@/utils/dates';
import { formatDurationHuman, formatMoney, formatPercent } from '@/utils/format';

export default function WrapUpScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { settings, today, profile, bumpData } = useApp();
  const params = useLocalSearchParams<{ date?: string }>();
  const date: DateKey = params.date && isValidDateKey(params.date) ? params.date : today;

  const [items, setItems] = useState<[string, string, string]>(['', '', '']);
  const [verdict, setVerdict] = useState<DayVerdict | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scale = useRef(new Animated.Value(0.6)).current;

  const { data } = useAsyncData(async () => {
    const [stats, existing, tasks, logs] = await Promise.all([dayStats(db, date, settings), getGratitude(db, date), listTasksForDate(db, date), listTimeLogsForDate(db, date)]);
    return { stats, existing, timeline: buildTimeline(tasks, logs) };
  }, [date]);

  useEffect(() => {
    if (data?.existing) {
      setItems([data.existing.item_1, data.existing.item_2, data.existing.item_3]);
    }
  }, [data?.existing]);

  useEffect(() => {
    if (!verdict) return;
    scale.setValue(0.6);
    Animated.spring(scale, { toValue: 1, friction: 5, tension: 80, useNativeDriver: true }).start();
    if (verdict.success) hapticSuccess();
    else hapticWarning();
  }, [verdict, scale]);

  const submit = async () => {
    if (items.some((i) => !i.trim())) {
      setError('Write all three. Small things count.');
      return;
    }
    if (!data?.stats) return;
    setError(null);
    setSaving(true);
    try {
      const result = evaluateDay(data.stats, settings, profile?.display_name ?? '');
      await saveGratitude(db, { date, items, wasSuccessfulDay: result.success });
      bumpData();
      setVerdict(result);
    } finally {
      setSaving(false);
    }
  };

  const stats = data?.stats;

  if (verdict) {
    return (
      <Screen>
        <View style={{ alignItems: 'flex-end' }}>
          <IconButton icon="x" onPress={() => router.back()} accessibilityLabel="Close" />
        </View>
        <View style={{ alignItems: 'center', gap: 16, paddingVertical: 24 }}>
          <Animated.View
            style={{
              transform: [{ scale }],
              width: 132,
              height: 132,
              borderRadius: 66,
              backgroundColor: verdict.success ? theme.colors.accent : theme.colors.surfaceTint,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Feather name={verdict.success ? 'award' : 'sunrise'} size={56} color={verdict.success ? theme.colors.onAccent : theme.colors.accentStrong} />
          </Animated.View>
          <Txt variant="display" align="center">
            {verdict.headline}
          </Txt>
          <Txt variant="body" tone="secondary" align="center">
            {verdict.detail}
          </Txt>
        </View>
        {verdict.wins.length > 0 ? (
          <Card variant="tint">
            <Txt variant="micro" tone="secondary" style={{ marginBottom: 8 }}>
              TODAY'S WINS
            </Txt>
            <View style={{ gap: 8 }}>
              {verdict.wins.map((w) => (
                <View key={w} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Feather name="check-circle" size={16} color={theme.colors.accentStrong} />
                  <Txt variant="label">{w}</Txt>
                </View>
              ))}
            </View>
          </Card>
        ) : null}
        {data && data.timeline.length > 0 ? (
          <Card>
            <Txt variant="heading">How the day ran</Txt>
            <Txt variant="caption" tone="tertiary" style={{ marginBottom: 8 }}>
              Planned slot vs the time you actually started and finished.
            </Txt>
            <DayTimeline rows={data.timeline} compact />
          </Card>
        ) : null}
        <Button label="Done" size="lg" fullWidth onPress={() => router.back()} />
        <Button label="See it in My Gratitude Fortress" icon="shield" variant="ghost" fullWidth onPress={() => { router.back(); router.push({ pathname: '/fortress/[month]', params: { month: date.slice(0, 7) } }); }} />
      </Screen>
    );
  }

  return (
    <Screen keyboard>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <Txt variant="micro" tone="secondary">
            WRAP UP · {relativeDayLabel(date, today).toUpperCase()}
          </Txt>
          <Txt variant="title">{formatDayLong(date)}</Txt>
        </View>
        <IconButton icon="x" onPress={() => router.back()} accessibilityLabel="Close" />
      </View>

      {stats ? (
        <Card padding={14}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <ProgressRing value={stats.completion_pct === null ? null : stats.completion_pct / 100} size={56} strokeWidth={5} label={formatPercent(stats.completion_pct)} labelVariant="caption" />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">
                {stats.completed_tasks}/{stats.total_tasks} tasks · {formatDurationHuman(stats.time_spent_seconds)} focused
              </Txt>
              <Txt variant="caption" tone={stats.budget_amount !== null && stats.spent_amount > stats.budget_amount ? 'danger' : 'tertiary'}>
                {formatMoney(stats.spent_amount, settings.currency_code)} spent{stats.budget_amount !== null ? ` of ${formatMoney(stats.budget_amount, settings.currency_code)}` : ''}
                {stats.overtime_seconds > 0 ? ` · ${formatDurationHuman(stats.overtime_seconds)} overtime` : ''}
              </Txt>
            </View>
          </View>
        </Card>
      ) : null}

      <View style={{ gap: 4 }}>
        <Txt variant="display">Three things you're grateful for</Txt>
        <Txt variant="body" tone="secondary">
          End the day by naming what went right. Then Excerpts tells you how the day measured up.
        </Txt>
      </View>

      {[0, 1, 2].map((i) => (
        <TextField
          key={i}
          label={`${i + 1}.`}
          value={items[i]}
          onChangeText={(t) => setItems((prev) => { const next: [string, string, string] = [prev[0], prev[1], prev[2]]; next[i] = t; return next; })}
          placeholder={['A person, a moment, a win…', 'Something small you noticed', 'Something you did for yourself'][i]}
          autoFocus={i === 0 && !data?.existing}
          returnKeyType={i === 2 ? 'done' : 'next'}
          error={error && !items[i].trim() ? error : undefined}
        />
      ))}

      <Button label={data?.existing ? 'Update & evaluate day' : 'Save & evaluate my day'} icon="moon" size="lg" fullWidth onPress={submit} loading={saving} />
      <Txt variant="caption" tone="tertiary" align="center">
        A successful day = at least {settings.success_threshold}% of tasks done{settings.success_requires_budget ? ' and spending within budget' : ''}. Change this in Settings.
      </Txt>
    </Screen>
  );
}
