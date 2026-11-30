import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { ProgressRing } from '@/components/charts/ProgressRing';
import { CATEGORY_ICONS } from '@/components/money/ExpenseRow';
import { IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconTile } from '@/components/ui/IconTile';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { useAsyncData } from '@/hooks/useAsyncData';
import { buildFortress, currentMonthKey, fortressDueMonth, isValidMonthKey, nextMonthKey, previousMonthKey, type FortressMonth } from '@/services/fortress';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey } from '@/types';
import { formatClock, formatDayLabel, formatDayLong } from '@/utils/dates';
import { formatDuration, formatDurationHuman, formatMoney, formatPercent, safePercent } from '@/utils/format';

type Section = 'all' | 'gratitude' | 'tasks' | 'journal' | 'money';

/**
 * One month's fortress: every gratitude brick, the successful days, the
 * tasks completed, the journal entries and the money — the month-end
 * compilation, readable as one long list or filtered by section.
 */
export default function FortressMonthScreen() {
  const router = useRouter();
  const db = useSQLiteContext();
  const { settings, today, updateSettings } = useApp();
  const params = useLocalSearchParams<{ month?: string }>();
  const month = isValidMonthKey(params.month) ? params.month : currentMonthKey(today);
  const [section, setSection] = useState<Section>('all');

  const { data } = useAsyncData(() => buildFortress(db, month, today), [month, today]);

  // Opening a month while it is due (its last days, or the first week after)
  // marks it seen so the Home nudge for it goes away.
  useEffect(() => {
    if (fortressDueMonth(today) === month && settings.fortress_seen_month < month) {
      updateSettings({ fortress_seen_month: month }).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, today]);

  const currency = settings.currency_code;
  const canGoNext = month < currentMonthKey(today);
  const goTo = (m: string) => router.setParams({ month: m });

  const show = (s: Section) => section === 'all' || section === s;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <IconButton icon="chevron-left" onPress={() => goTo(previousMonthKey(month))} accessibilityLabel="Previous month" />
          <IconButton icon="chevron-right" onPress={() => goTo(nextMonthKey(month))} accessibilityLabel="Next month" disabled={!canGoNext} />
        </View>
      </View>
      <View>
        <Txt variant="micro" tone="secondary">
          MY GRATITUDE FORTRESS · {data?.inProgress ? 'BEING BUILT' : 'COMPLETE'}
        </Txt>
        <Txt variant="display">{data?.title ?? ''}</Txt>
      </View>

      {data ? <WallCard data={data} /> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(
          [
            ['all', 'Everything'],
            ['gratitude', 'Gratitude'],
            ['tasks', 'Tasks'],
            ['journal', 'Journal'],
            ['money', 'Money'],
          ] as [Section, string][]
        ).map(([key, label]) => (
          <Chip key={key} label={label} selected={section === key} onPress={() => setSection(key)} small />
        ))}
      </View>

      {data && show('gratitude') ? <GratitudeSection data={data} onOpenDay={(d) => router.push(`/day/${d}`)} /> : null}
      {data && show('tasks') ? <TasksSection data={data} onOpenDay={(d) => router.push(`/day/${d}`)} /> : null}
      {data && show('journal') ? <JournalSection data={data} onOpenDay={(d) => router.push(`/journal/${d}`)} /> : null}
      {data && show('money') ? <MoneySection data={data} currency={currency} /> : null}

      {data && data.inProgress ? (
        <Card variant="outline">
          <Txt variant="label" tone="secondary">
            This month is still being built. Every evening wrap-up adds bricks; on the last evening a notification brings you back here to see it whole.
          </Txt>
        </Card>
      ) : null}
    </Screen>
  );
}

/* ------------------------------ Sections ------------------------------ */

function WallCard({ data }: { data: FortressMonth }) {
  const theme = useTheme();
  const successRatio = safePercent(data.successfulDays.length, Math.max(1, data.daysElapsed));
  const columns = 10;
  const bricks = data.bricks;
  const rows = Math.max(3, Math.ceil(Math.max(bricks.length, 1) / columns));
  return (
    <Card variant="navy">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 }}>
        <ProgressRing value={successRatio === null ? null : successRatio / 100} size={64} strokeWidth={6} label={formatPercent(successRatio)} labelVariant="label" color="#FFFFFF" trackColor="rgba(255,255,255,0.18)" />
        <View style={{ flex: 1 }}>
          <Txt variant="heading" style={{ color: '#FFFFFF' }}>
            {bricks.length} brick{bricks.length === 1 ? '' : 's'} · {data.successfulDays.length} tower{data.successfulDays.length === 1 ? '' : 's'}
          </Txt>
          <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.7)' }}>
            {data.reflectedDays} of {data.daysElapsed} evenings reflected on
            {data.longestSuccessStreak > 1 ? ` · best streak ${data.longestSuccessStreak} days` : ''}
          </Txt>
        </View>
      </View>
      {/* The wall: one block per brick laid this month; successful days glow. */}
      <View style={{ gap: 4 }}>
        {Array.from({ length: rows }, (_, r) => (
          <View key={r} style={{ flexDirection: 'row', gap: 4, marginLeft: r % 2 === 0 ? 0 : 10 }}>
            {Array.from({ length: columns }, (_, c) => {
              const i = (rows - 1 - r) * columns + c; // fill from the bottom row up
              const brick = bricks[i];
              return (
                <View
                  key={c}
                  style={{
                    flex: 1,
                    height: 14,
                    borderRadius: 3,
                    backgroundColor: brick ? (brick.successful ? theme.colors.surfaceTint : 'rgba(255,255,255,0.82)') : 'rgba(255,255,255,0.08)',
                  }}
                />
              );
            })}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 14, marginTop: 12 }}>
        <Legend color="rgba(255,255,255,0.82)" text="Gratitude brick" />
        <Legend color={theme.colors.surfaceTint} text="On a successful day" />
      </View>
    </Card>
  );
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 12, height: 8, borderRadius: 2, backgroundColor: color }} />
      <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.7)' }}>
        {text}
      </Txt>
    </View>
  );
}

function SectionTitle({ icon, title, count }: { icon: string; title: string; count?: string }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
      <Feather name={icon} size={14} color={theme.colors.accentStrong} />
      <Txt variant="micro" tone="secondary" style={{ flex: 1 }}>
        {title.toUpperCase()}
      </Txt>
      {count ? (
        <Txt variant="caption" tone="tertiary">
          {count}
        </Txt>
      ) : null}
    </View>
  );
}

function GratitudeSection({ data, onOpenDay }: { data: FortressMonth; onOpenDay: (d: DateKey) => void }) {
  const theme = useTheme();
  const byDay = data.gratitudeDays;
  return (
    <Card variant="tint">
      <SectionTitle icon="star" title="Gratitude bricks" count={`${data.bricks.length} bricks · ${byDay.length} days`} />
      {byDay.length === 0 ? (
        <EmptyState icon="star" title="No bricks yet" body="Write three things you are grateful for in the evening wrap-up and they land here." compact />
      ) : (
        <View style={{ gap: 6 }}>
          {byDay.map((g) => (
            <Pressable key={g.id} onPress={() => onOpenDay(g.date)} style={({ pressed }: { pressed: boolean }) => ({ paddingVertical: 8, borderTopWidth: 1, borderTopColor: theme.colors.surfaceTintStrong, opacity: pressed ? 0.7 : 1 })}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Txt variant="label" style={{ flex: 1 }}>
                  {formatDayLabel(g.date)}
                </Txt>
                {g.was_successful_day === 1 ? <Chip label="Successful day" icon="award" tone="success" small /> : null}
              </View>
              {[g.item_1, g.item_2, g.item_3].map((item, i) =>
                item.trim() ? (
                  <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
                    <Txt variant="bodyStrong" tone="accent">
                      {i + 1}.
                    </Txt>
                    <Txt variant="body" style={{ flex: 1 }}>
                      {item}
                    </Txt>
                  </View>
                ) : null,
              )}
            </Pressable>
          ))}
        </View>
      )}
    </Card>
  );
}

function TasksSection({ data, onOpenDay }: { data: FortressMonth; onOpenDay: (d: DateKey) => void }) {
  const theme = useTheme();
  const pct = safePercent(data.tasksCompleted, data.tasksTotal);
  return (
    <Card>
      <SectionTitle icon="check-circle" title="Tasks completed" count={`${data.tasksCompleted} of ${data.tasksTotal}`} />
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
        <Stat label="Completed" value={formatPercent(pct)} />
        <Stat label="Time put in" value={formatDurationHuman(data.timeSpentSeconds)} />
        <Stat label="Overtime" value={data.overtimeSeconds > 0 ? `+${formatDuration(data.overtimeSeconds)}` : 'None'} danger={data.overtimeSeconds > 0} />
      </View>
      {pct !== null ? <ProgressBar value={pct / 100} /> : null}
      {data.bestDay ? (
        <Txt variant="caption" tone="secondary" style={{ marginTop: 8 }}>
          Best day: {formatDayLong(data.bestDay.date)} · {data.bestDay.completed} task{data.bestDay.completed === 1 ? '' : 's'} done
          {data.onTimeTasks > 0 ? ` · ${data.onTimeTasks} finished within their time` : ''}
        </Txt>
      ) : null}
      {data.completedTasks.length === 0 ? (
        <EmptyState icon="check-circle" title="Nothing completed yet" body="Tasks you mark as completed are listed here, day by day." compact />
      ) : (
        <View style={{ gap: 2, marginTop: 8 }}>
          {data.completedTasks.map((t, i) => {
            const newDay = i === 0 || data.completedTasks[i - 1].date !== t.date;
            return (
              <View key={t.id}>
                {newDay ? (
                  <Pressable onPress={() => onOpenDay(t.date)} style={{ paddingTop: 10, paddingBottom: 4 }}>
                    <Txt variant="micro" tone="tertiary">
                      {formatDayLabel(t.date).toUpperCase()}
                    </Txt>
                  </Pressable>
                ) : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
                  <Feather name="check-circle" size={16} color={theme.colors.success} />
                  <Txt variant="label" numberOfLines={1} style={{ flex: 1 }}>
                    {t.title}
                  </Txt>
                  <Txt variant="caption" tone={t.overtime_seconds > 0 ? 'danger' : 'tertiary'} style={{ fontVariant: ['tabular-nums'] }}>
                    {t.time_spent_seconds > 0 ? formatDuration(t.time_spent_seconds) : '—'}
                    {t.overtime_seconds > 0 ? ` (+${formatDuration(t.overtime_seconds)})` : ''}
                  </Txt>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );
}

function JournalSection({ data, onOpenDay }: { data: FortressMonth; onOpenDay: (d: DateKey) => void }) {
  const theme = useTheme();
  return (
    <Card>
      <SectionTitle icon="book-open" title="Journal" count={`${data.journalEntries.length} entries · ${data.journalDays} days`} />
      {data.journalEntries.length === 0 ? (
        <EmptyState icon="book-open" title="No entries this month" body="Journal entries, with their photos and voice notes, are gathered here." compact />
      ) : (
        <View style={{ gap: 2 }}>
          {data.journalEntries.map((j, i) => {
            const newDay = i === 0 || data.journalEntries[i - 1].date !== j.date;
            return (
              <View key={j.id}>
                {newDay ? (
                  <View style={{ paddingTop: 10, paddingBottom: 4 }}>
                    <Txt variant="micro" tone="tertiary">
                      {formatDayLabel(j.date).toUpperCase()}
                    </Txt>
                  </View>
                ) : null}
                <Pressable onPress={() => onOpenDay(j.date)} style={({ pressed }: { pressed: boolean }) => ({ paddingVertical: 8, borderTopWidth: 1, borderTopColor: theme.colors.border, opacity: pressed ? 0.7 : 1 })}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                    <Txt variant="caption" tone="tertiary" style={{ fontVariant: ['tabular-nums'] }}>
                      {formatClock(j.created_at)}
                    </Txt>
                    {j.audio_count > 0 ? <Feather name="mic" size={12} color={theme.colors.textTertiary} /> : null}
                    {j.image_count > 0 ? <Feather name="image" size={12} color={theme.colors.textTertiary} /> : null}
                  </View>
                  <Txt variant="body" numberOfLines={3}>
                    {j.preview.trim() || (j.audio_count > 0 ? 'Voice entry' : j.image_count > 0 ? 'Photo entry' : 'Empty entry')}
                  </Txt>
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );
}

function MoneySection({ data, currency }: { data: FortressMonth; currency: string }) {
  const theme = useTheme();
  const ratio = data.budgeted > 0 ? data.spent / data.budgeted : null;
  return (
    <Card>
      <SectionTitle icon="credit-card" title="Money" count={data.budgetedDays > 0 ? `${data.daysWithinBudget} of ${data.budgetedDays} days within budget` : undefined} />
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
        <Stat label="Spent" value={formatMoney(data.spent, currency, { compact: true })} danger={ratio !== null && ratio > 1} />
        <Stat label="Budgeted" value={data.budgeted > 0 ? formatMoney(data.budgeted, currency, { compact: true }) : '—'} />
        <Stat label={ratio !== null && data.spent > data.budgeted ? 'Over by' : 'Left'} value={ratio !== null ? formatMoney(Math.abs(data.budgeted - data.spent), currency, { compact: true }) : '—'} danger={ratio !== null && ratio > 1} />
      </View>
      {ratio !== null ? <ProgressBar value={ratio} /> : null}
      {data.categories.length === 0 ? (
        <Txt variant="caption" tone="tertiary" style={{ marginTop: 8 }}>
          No expenses logged this month.
        </Txt>
      ) : (
        <View style={{ gap: 8, marginTop: 10 }}>
          {data.categories.map((c) => (
            <View key={c.category} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: theme.colors.border }}>
              <IconTile name={CATEGORY_ICONS[c.category] ?? 'tag'} size={30} iconSize={13} background={theme.colors.surfaceAlt} bordered={false} />
              <View style={{ flex: 1 }}>
                <Txt variant="label">{c.category}</Txt>
                <Txt variant="caption" tone="tertiary">
                  {c.count} expense{c.count === 1 ? '' : 's'}
                </Txt>
              </View>
              <Txt variant="label" style={{ fontVariant: ['tabular-nums'] }}>
                {formatMoney(c.spent, currency)}
              </Txt>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

function Stat({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surfaceAlt, borderRadius: 14, padding: 10 }}>
      <Txt variant="caption" tone="secondary" numberOfLines={1}>
        {label}
      </Txt>
      <Txt variant="bodyStrong" tone={danger ? 'danger' : 'primary'} numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Txt>
    </View>
  );
}
