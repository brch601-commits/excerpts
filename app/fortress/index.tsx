import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React from 'react';
import { View } from 'react-native';

import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Screen, ScreenHeader } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { useAsyncData } from '@/hooks/useAsyncData';
import { currentMonthKey, listFortressMonths, monthTitle, type FortressMonthRow } from '@/services/fortress';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { formatMoney } from '@/utils/format';

/**
 * My Gratitude Fortress — one card per month, newest first. The current
 * month is always listed so the fortress can be visited while it is being
 * built; past months are the finished compilations.
 */
export default function FortressIndexScreen() {
  const router = useRouter();
  const db = useSQLiteContext();
  const { settings, today } = useApp();

  const { data } = useAsyncData(async () => {
    const rows = await listFortressMonths(db);
    const current = currentMonthKey(today);
    if (!rows.some((r) => r.month === current)) {
      rows.unshift({ month: current, gratitude_days: 0, successful_days: 0, bricks: 0, tasks_total: 0, tasks_completed: 0, journal_entries: 0, spent: 0 });
    }
    return rows.filter((r) => r.month <= current);
  }, [today]);

  const rows = data ?? [];
  const totalBricks = rows.reduce((acc, r) => acc + r.bricks, 0);
  const totalSuccess = rows.reduce((acc, r) => acc + r.successful_days, 0);
  const totalTasks = rows.reduce((acc, r) => acc + r.tasks_completed, 0);

  return (
    <Screen>
      <ScreenHeader title="My Gratitude Fortress" subtitle="Every month, everything you were grateful for, finished and built — in one place." onBack={() => router.back()} />

      <Card variant="navy">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="shield" size={20} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="heading" style={{ color: '#FFFFFF' }}>
              The whole fortress
            </Txt>
            <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.7)' }}>
              Built brick by brick, one evening at a time.
            </Txt>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[
            { label: 'Bricks', value: totalBricks, hint: 'gratitude' },
            { label: 'Towers', value: totalSuccess, hint: 'successful days' },
            { label: 'Done', value: totalTasks, hint: 'tasks' },
          ].map((m) => (
            <View key={m.label} style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 16, padding: 12 }}>
              <Txt variant="metric" style={{ color: '#FFFFFF' }}>
                {m.value}
              </Txt>
              <Txt variant="micro" style={{ color: 'rgba(255,255,255,0.75)' }}>
                {m.label.toUpperCase()}
              </Txt>
              <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.55)' }}>
                {m.hint}
              </Txt>
            </View>
          ))}
        </View>
      </Card>

      {rows.length === 0 ? (
        <EmptyState icon="shield" title="No bricks laid yet" body="Each evening wrap-up adds three bricks. The first month's fortress appears here as soon as you start." />
      ) : (
        <View style={{ gap: 12 }}>
          {rows.map((row) => (
            <MonthCard key={row.month} row={row} current={row.month === currentMonthKey(today)} currency={settings.currency_code} onPress={() => router.push({ pathname: '/fortress/[month]', params: { month: row.month } })} />
          ))}
        </View>
      )}
      <Txt variant="caption" tone="tertiary" align="center">
        On the last evening of each month a notification brings you here.
      </Txt>
    </Screen>
  );
}

function MonthCard({ row, current, currency, onPress }: { row: FortressMonthRow; current: boolean; currency: string; onPress: () => void }) {
  const theme = useTheme();
  const wallBricks = Math.min(row.bricks, 36);
  return (
    <Card onPress={onPress} variant={current ? 'tint' : 'surface'}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <View style={{ flex: 1 }}>
          <Txt variant="heading">{monthTitle(row.month)}</Txt>
          <Txt variant="caption" tone="secondary">
            {current ? 'Being built now' : 'Complete'} · {row.bricks} brick{row.bricks === 1 ? '' : 's'} · {row.successful_days} successful day{row.successful_days === 1 ? '' : 's'}
          </Txt>
        </View>
        <Feather name="chevron-right" size={18} color={theme.colors.textTertiary} />
      </View>
      {/* A tiny wall: one block per gratitude brick (capped), success in accent. */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3, marginBottom: 10 }}>
        {Array.from({ length: Math.max(wallBricks, 12) }, (_, i) => (
          <View
            key={i}
            style={{
              width: 14,
              height: 8,
              borderRadius: 2,
              backgroundColor: i < wallBricks ? (current ? theme.colors.ringDark : theme.colors.accent) : current ? theme.colors.surfaceTintStrong : theme.colors.border,
              opacity: i < wallBricks ? 1 : 0.7,
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <Stat icon="check-circle" text={`${row.tasks_completed}/${row.tasks_total} tasks`} />
        <Stat icon="book-open" text={`${row.journal_entries} journal`} />
        <Stat icon="credit-card" text={formatMoney(row.spent, currency, { compact: true })} />
      </View>
    </Card>
  );
}

function Stat({ icon, text }: { icon: string; text: string }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <Feather name={icon} size={12} color={theme.colors.textTertiary} />
      <Txt variant="caption" tone="secondary">
        {text}
      </Txt>
    </View>
  );
}
