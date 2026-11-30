import type { SQLiteDatabase } from 'expo-sqlite';

import { gratitudeByDateRange } from '@/db/repositories/gratitude';
import { budgetsByDateRange, spendByCategory, spendByDateRange } from '@/db/repositories/money';
import { completionByDateRange, countTrackedDays, firstTrackedDate, timeByDateRange } from '@/db/repositories/tasks';
import type { AppSettings, DailyGratitude, DateKey, DayStats, ExpenseCategory } from '@/types';
import { addDays, eachDay, endOfMonth, startOfMonth, startOfWeek } from '@/utils/dates';
import { safePercent } from '@/utils/format';

export type RangeKey = 'this_week' | 'last_7' | 'month' | 'all_time';

export const RANGE_LABELS: Record<RangeKey, string> = {
  this_week: 'This Week',
  last_7: 'Last 7 Days',
  month: 'Monthly',
  all_time: 'All-Time',
};

export interface DateRange {
  from: DateKey;
  to: DateKey;
}

export async function resolveRange(db: SQLiteDatabase, key: RangeKey, today: DateKey): Promise<DateRange> {
  switch (key) {
    case 'this_week':
      return { from: startOfWeek(today), to: addDays(startOfWeek(today), 6) };
    case 'last_7':
      return { from: addDays(today, -6), to: today };
    case 'month':
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case 'all_time': {
      const first = await firstTrackedDate(db);
      return { from: first ?? today, to: today };
    }
    default:
      return { from: today, to: today };
  }
}

/** Effective budget for a day: explicit row, else the default (0 => none). */
function effectiveBudget(explicit: number | undefined, defaultBudget: number): number | null {
  if (explicit !== undefined) return explicit > 0 ? explicit : null;
  return defaultBudget > 0 ? defaultBudget : null;
}

/** Per-day stats for every day in [from, to] (days with no data are zero-filled). */
export async function dayStatsForRange(
  db: SQLiteDatabase,
  range: DateRange,
  settings: Pick<AppSettings, 'default_daily_budget'>,
): Promise<DayStats[]> {
  const [completion, time, spend, budgets] = await Promise.all([
    completionByDateRange(db, range.from, range.to),
    timeByDateRange(db, range.from, range.to),
    spendByDateRange(db, range.from, range.to),
    budgetsByDateRange(db, range.from, range.to),
  ]);
  const completionMap = new Map(completion.map((r) => [r.date, r]));
  const timeMap = new Map(time.map((r) => [r.date, r]));
  const spendMap = new Map(spend.map((r) => [r.date, r]));
  const budgetMap = new Map(budgets.map((r) => [r.date, r.budget_amount]));

  return eachDay(range.from, range.to).map((date) => {
    const c = completionMap.get(date);
    const t = timeMap.get(date);
    const s = spendMap.get(date);
    const total = c?.total ?? 0;
    const completed = c?.completed ?? 0;
    return {
      date,
      total_tasks: total,
      completed_tasks: completed,
      completion_pct: safePercent(completed, total),
      allocated_seconds: t?.allocated ?? 0,
      time_spent_seconds: t?.spent ?? 0,
      overtime_seconds: t?.overtime ?? 0,
      budget_amount: effectiveBudget(budgetMap.get(date), settings.default_daily_budget),
      spent_amount: s?.spent ?? 0,
      expense_count: s?.count ?? 0,
    };
  });
}

export async function dayStats(
  db: SQLiteDatabase,
  date: DateKey,
  settings: Pick<AppSettings, 'default_daily_budget'>,
): Promise<DayStats> {
  const [stats] = await dayStatsForRange(db, { from: date, to: date }, settings);
  return stats;
}

export interface RangeSummary {
  range: DateRange;
  days: DayStats[];
  daysTracked: number;
  totalTasks: number;
  completedTasks: number;
  completionPct: number | null;
  timeSpentSeconds: number;
  onTimeSeconds: number;
  overtimeSeconds: number;
  allocatedSeconds: number;
  spent: number;
  budgeted: number;
  budgetedDays: number;
  successfulDays: number;
  reflectedDays: number;
  categories: { category: ExpenseCategory; spent: number; count: number }[];
  gratitude: DailyGratitude[];
  allTimeDaysTracked: number;
}

export async function summarizeRange(
  db: SQLiteDatabase,
  range: DateRange,
  settings: Pick<AppSettings, 'default_daily_budget'>,
): Promise<RangeSummary> {
  const [days, categories, gratitude, allTimeDaysTracked] = await Promise.all([
    dayStatsForRange(db, range, settings),
    spendByCategory(db, range.from, range.to),
    gratitudeByDateRange(db, range.from, range.to),
    countTrackedDays(db),
  ]);

  const totals = days.reduce(
    (acc, d) => {
      acc.totalTasks += d.total_tasks;
      acc.completedTasks += d.completed_tasks;
      acc.timeSpentSeconds += d.time_spent_seconds;
      acc.overtimeSeconds += d.overtime_seconds;
      acc.allocatedSeconds += d.allocated_seconds;
      acc.spent += d.spent_amount;
      if (d.budget_amount !== null && (d.expense_count > 0 || d.total_tasks > 0 || d.date <= range.to)) {
        acc.budgeted += d.budget_amount;
        acc.budgetedDays += 1;
      }
      const tracked = d.total_tasks > 0 || d.expense_count > 0 || d.time_spent_seconds > 0;
      if (tracked) acc.daysTracked += 1;
      return acc;
    },
    {
      totalTasks: 0,
      completedTasks: 0,
      timeSpentSeconds: 0,
      overtimeSeconds: 0,
      allocatedSeconds: 0,
      spent: 0,
      budgeted: 0,
      budgetedDays: 0,
      daysTracked: 0,
    },
  );

  return {
    range,
    days,
    daysTracked: totals.daysTracked,
    totalTasks: totals.totalTasks,
    completedTasks: totals.completedTasks,
    completionPct: safePercent(totals.completedTasks, totals.totalTasks),
    timeSpentSeconds: totals.timeSpentSeconds,
    onTimeSeconds: Math.max(0, totals.timeSpentSeconds - totals.overtimeSeconds),
    overtimeSeconds: totals.overtimeSeconds,
    allocatedSeconds: totals.allocatedSeconds,
    spent: totals.spent,
    budgeted: totals.budgeted,
    budgetedDays: totals.budgetedDays,
    successfulDays: gratitude.filter((g) => g.was_successful_day === 1).length,
    reflectedDays: gratitude.length,
    categories,
    gratitude,
    allTimeDaysTracked,
  };
}
