import React from 'react';
import { Pressable, View } from 'react-native';

import { ProgressRing } from '@/components/charts/ProgressRing';
import { IconButton } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { hapticSelection } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey } from '@/types';
import { WEEKDAY_SHORT, addDays, addMonths, buildMonthGrid, formatMonthTitle } from '@/utils/dates';

export interface DaySuccess {
  total: number;
  completed: number;
}

interface MonthCalendarProps {
  monthKey: DateKey;
  selected: DateKey;
  today: DateKey;
  successByDate: Map<DateKey, DaySuccess>;
  onSelect: (date: DateKey) => void;
  onChangeMonth: (monthKey: DateKey) => void;
}

function colorFor(pct: number, theme: ReturnType<typeof useTheme>): string {
  if (pct >= 70) return theme.colors.success;
  if (pct >= 40) return theme.colors.warning;
  return theme.colors.danger;
}

/** Month grid: every date cell shows its task-success ring and percentage. */
export function MonthCalendar({ monthKey, selected, today, successByDate, onSelect, onChangeMonth }: MonthCalendarProps) {
  const theme = useTheme();
  const weeks = buildMonthGrid(monthKey);
  const monthPrefix = monthKey.slice(0, 7);

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="chevron-left" size={36} onPress={() => onChangeMonth(addMonths(monthKey, -1))} accessibilityLabel="Previous month" />
        <Pressable onPress={() => onChangeMonth(today)} accessibilityLabel="Jump to today">
          <Txt variant="heading">{formatMonthTitle(monthKey)}</Txt>
        </Pressable>
        <IconButton icon="chevron-right" size={36} onPress={() => onChangeMonth(addMonths(monthKey, 1))} accessibilityLabel="Next month" />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAY_SHORT.map((d) => (
          <View key={d} style={{ flex: 1, alignItems: 'center' }}>
            <Txt variant="micro" tone="tertiary">
              {d.slice(0, 2).toUpperCase()}
            </Txt>
          </View>
        ))}
      </View>
      {weeks.map((week, wi) => (
        <View key={wi} style={{ flexDirection: 'row' }}>
          {week.map((date) => {
            const inMonth = date.startsWith(monthPrefix);
            const isSelected = date === selected;
            const isToday = date === today;
            const stat = successByDate.get(date);
            const pct = stat && stat.total > 0 ? Math.round((stat.completed / stat.total) * 100) : null;
            const ringColor = pct === null ? theme.colors.ringTrack : colorFor(pct, theme);
            return (
              <Pressable
                key={date}
                onPress={() => {
                  hapticSelection();
                  onSelect(date);
                }}
                accessibilityRole="button"
                accessibilityLabel={date}
                accessibilityState={{ selected: isSelected }}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 3 }}
              >
                <View
                  style={{
                    width: 42,
                    height: 54,
                    borderRadius: 14,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 2,
                    backgroundColor: isSelected ? theme.colors.navPill : isToday ? theme.colors.surfaceTint : 'transparent',
                    opacity: inMonth ? 1 : 0.35,
                  }}
                >
                  <ProgressRing
                    value={pct === null ? null : pct / 100}
                    size={26}
                    strokeWidth={2.5}
                    color={isSelected ? theme.colors.navActiveBg : ringColor}
                    trackColor={isSelected ? 'rgba(255,255,255,0.25)' : theme.colors.ringTrack}
                  >
                    <Txt variant="micro" tone="inherit" style={{ color: isSelected ? theme.colors.navIcon : theme.colors.text, fontSize: 10 }}>
                      {parseInt(date.slice(8, 10), 10)}
                    </Txt>
                  </ProgressRing>
                  <Txt variant="micro" tone="inherit" style={{ fontSize: 9, color: isSelected ? theme.colors.navIcon : pct === null ? theme.colors.textTertiary : ringColor }}>
                    {pct === null ? '·' : `${pct}%`}
                  </Txt>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

interface WeekStripProps {
  weekStart: DateKey;
  selected: DateKey;
  today: DateKey;
  successByDate: Map<DateKey, DaySuccess>;
  onSelect: (date: DateKey) => void;
}

/** Compact seven-day strip used in weekly view. */
export function WeekStrip({ weekStart, selected, today, successByDate, onSelect }: WeekStripProps) {
  const theme = useTheme();
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {days.map((date, i) => {
        const isSelected = date === selected;
        const isToday = date === today;
        const stat = successByDate.get(date);
        const pct = stat && stat.total > 0 ? Math.round((stat.completed / stat.total) * 100) : null;
        return (
          <Pressable
            key={date}
            onPress={() => {
              hapticSelection();
              onSelect(date);
            }}
            accessibilityRole="button"
            accessibilityLabel={date}
            style={{
              flex: 1,
              alignItems: 'center',
              paddingVertical: 10,
              borderRadius: 16,
              gap: 6,
              backgroundColor: isSelected ? theme.colors.navPill : theme.colors.surface,
              borderWidth: isToday && !isSelected ? 1.5 : 1,
              borderColor: isToday && !isSelected ? theme.colors.accent : theme.colors.border,
            }}
          >
            <Txt variant="micro" tone="inherit" style={{ color: isSelected ? theme.colors.navIcon : theme.colors.textTertiary }}>
              {WEEKDAY_SHORT[i].slice(0, 2).toUpperCase()}
            </Txt>
            <ProgressRing
              value={pct === null ? null : pct / 100}
              size={30}
              strokeWidth={3}
              color={isSelected ? theme.colors.navActiveBg : pct === null ? theme.colors.ringTrack : colorFor(pct, theme)}
              trackColor={isSelected ? 'rgba(255,255,255,0.25)' : theme.colors.ringTrack}
            >
              <Txt variant="micro" tone="inherit" style={{ color: isSelected ? theme.colors.navIcon : theme.colors.text, fontSize: 10 }}>
                {parseInt(date.slice(8, 10), 10)}
              </Txt>
            </ProgressRing>
          </Pressable>
        );
      })}
    </View>
  );
}
