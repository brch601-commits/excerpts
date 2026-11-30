import type { SQLiteDatabase } from 'expo-sqlite';

import { gratitudeByDateRange } from '@/db/repositories/gratitude';
import { budgetsByDateRange, spendByCategory, spendByDateRange } from '@/db/repositories/money';
import type { DailyGratitude, DateKey, ExpenseCategory } from '@/types';
import { eachDay, endOfMonth, formatMonthTitle, startOfMonth, toDateKey } from '@/utils/dates';

/**
 * My Gratitude Fortress — the month-end compilation.
 *
 * Every gratitude item written during a month is a brick; every successful
 * day a tower. The fortress for a month gathers all of them together with
 * the tasks completed, the time put in, the journal entries and the money,
 * so the whole month can be seen in one place.
 */

export type MonthKey = string; // "YYYY-MM"

export function monthKeyOf(date: DateKey): MonthKey {
  return date.slice(0, 7);
}

export function currentMonthKey(today: DateKey): MonthKey {
  return monthKeyOf(today);
}

export function previousMonthKey(monthKey: MonthKey): MonthKey {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function nextMonthKey(monthKey: MonthKey): MonthKey {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function isValidMonthKey(value: string | undefined | null): value is MonthKey {
  return !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function monthRange(monthKey: MonthKey): { from: DateKey; to: DateKey } {
  const from: DateKey = `${monthKey}-01`;
  return { from: startOfMonth(from), to: endOfMonth(from) };
}

export function monthTitle(monthKey: MonthKey): string {
  return formatMonthTitle(`${monthKey}-01`);
}

export interface FortressMonthRow {
  month: MonthKey;
  gratitude_days: number;
  successful_days: number;
  bricks: number; // non-empty gratitude items
  tasks_total: number;
  tasks_completed: number;
  journal_entries: number;
  spent: number;
}

/** Every month that has anything recorded, newest first. */
export async function listFortressMonths(db: SQLiteDatabase): Promise<FortressMonthRow[]> {
  return db.getAllAsync<FortressMonthRow>(
    `WITH months AS (
       SELECT DISTINCT substr(date, 1, 7) AS month FROM daily_gratitude
       UNION SELECT DISTINCT substr(date, 1, 7) FROM tasks
       UNION SELECT DISTINCT substr(date, 1, 7) FROM journal_entries
       UNION SELECT DISTINCT substr(date, 1, 7) FROM expenses
     )
     SELECT m.month AS month,
       (SELECT COUNT(*) FROM daily_gratitude g WHERE substr(g.date, 1, 7) = m.month) AS gratitude_days,
       (SELECT COUNT(*) FROM daily_gratitude g WHERE substr(g.date, 1, 7) = m.month AND g.was_successful_day = 1) AS successful_days,
       (SELECT COALESCE(SUM((g.item_1 <> '') + (g.item_2 <> '') + (g.item_3 <> '')), 0)
          FROM daily_gratitude g WHERE substr(g.date, 1, 7) = m.month) AS bricks,
       (SELECT COUNT(*) FROM tasks t WHERE substr(t.date, 1, 7) = m.month) AS tasks_total,
       (SELECT COUNT(*) FROM tasks t WHERE substr(t.date, 1, 7) = m.month AND t.is_completed = 1) AS tasks_completed,
       (SELECT COUNT(*) FROM journal_entries j WHERE substr(j.date, 1, 7) = m.month) AS journal_entries,
       (SELECT COALESCE(SUM(e.amount), 0) FROM expenses e WHERE substr(e.date, 1, 7) = m.month) AS spent
     FROM months m
     WHERE length(m.month) = 7
     ORDER BY m.month DESC`,
  );
}

export interface GratitudeBrick {
  date: DateKey;
  index: number; // 1..3
  text: string;
  successful: boolean;
}

export interface CompletedTaskRow {
  id: number;
  date: DateKey;
  title: string;
  allocated_seconds: number;
  time_spent_seconds: number;
  overtime_seconds: number;
  completed_at: string | null;
}

export interface JournalPreviewRow {
  id: number;
  date: DateKey;
  created_at: string;
  preview: string;
  audio_count: number;
  image_count: number;
}

export interface FortressMonth {
  month: MonthKey;
  title: string;
  from: DateKey;
  to: DateKey;
  daysInMonth: number;
  daysElapsed: number; // days of the month that are already in the past (incl. today)
  inProgress: boolean;
  // Gratitude
  bricks: GratitudeBrick[];
  gratitudeDays: DailyGratitude[];
  successfulDays: DateKey[];
  reflectedDays: number;
  longestSuccessStreak: number;
  // Tasks & time
  tasksTotal: number;
  tasksCompleted: number;
  completedTasks: CompletedTaskRow[];
  timeSpentSeconds: number;
  overtimeSeconds: number;
  onTimeTasks: number;
  bestDay: { date: DateKey; completed: number } | null;
  // Journal
  journalEntries: JournalPreviewRow[];
  journalDays: number;
  // Money
  spent: number;
  budgeted: number;
  budgetedDays: number;
  daysWithinBudget: number;
  categories: { category: ExpenseCategory; spent: number; count: number }[];
}

function longestStreak(successful: Set<DateKey>, days: DateKey[]): number {
  let best = 0;
  let run = 0;
  days.forEach((d) => {
    if (successful.has(d)) {
      run += 1;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
  });
  return best;
}

export async function buildFortress(db: SQLiteDatabase, monthKey: MonthKey, today: DateKey): Promise<FortressMonth> {
  const { from, to } = monthRange(monthKey);
  const days = eachDay(from, to);

  const [gratitude, completedTasks, taskTotals, journalEntries, spendRows, budgets, categories] = await Promise.all([
    gratitudeByDateRange(db, from, to),
    db.getAllAsync<CompletedTaskRow>(
      `SELECT id, date, title, allocated_seconds, time_spent_seconds, overtime_seconds, completed_at
       FROM tasks WHERE date BETWEEN ? AND ? AND is_completed = 1
       ORDER BY date ASC, COALESCE(completed_at, updated_at) ASC`,
      [from, to],
    ),
    db.getFirstAsync<{ total: number; spent: number; overtime: number }>(
      `SELECT COUNT(*) AS total,
         COALESCE(SUM(time_spent_seconds), 0) AS spent,
         COALESCE(SUM(overtime_seconds), 0) AS overtime
       FROM tasks WHERE date BETWEEN ? AND ?`,
      [from, to],
    ),
    db.getAllAsync<JournalPreviewRow>(
      `SELECT j.id, j.date, j.created_at,
         substr(j.text_content, 1, 160) AS preview,
         (SELECT COUNT(*) FROM journal_media m WHERE m.journal_entry_id = j.id AND m.type = 'audio') AS audio_count,
         (SELECT COUNT(*) FROM journal_media m WHERE m.journal_entry_id = j.id AND m.type = 'image') AS image_count
       FROM journal_entries j WHERE j.date BETWEEN ? AND ?
       ORDER BY j.date ASC, j.created_at ASC`,
      [from, to],
    ),
    spendByDateRange(db, from, to),
    budgetsByDateRange(db, from, to),
    spendByCategory(db, from, to),
  ]);

  const successful = new Set<DateKey>(gratitude.filter((g) => g.was_successful_day === 1).map((g) => g.date));
  const bricks: GratitudeBrick[] = [];
  gratitude.forEach((g) => {
    [g.item_1, g.item_2, g.item_3].forEach((text, i) => {
      if (text.trim().length > 0) bricks.push({ date: g.date, index: i + 1, text: text.trim(), successful: successful.has(g.date) });
    });
  });

  const completedByDate = new Map<DateKey, number>();
  completedTasks.forEach((t) => completedByDate.set(t.date, (completedByDate.get(t.date) ?? 0) + 1));
  let bestDay: FortressMonth['bestDay'] = null;
  completedByDate.forEach((completed, date) => {
    if (!bestDay || completed > bestDay.completed) bestDay = { date, completed };
  });

  const spentByDate = new Map<DateKey, number>();
  spendRows.forEach((r) => spentByDate.set(r.date, r.spent));
  let budgeted = 0;
  let budgetedDays = 0;
  let daysWithinBudget = 0;
  budgets.forEach((b) => {
    if (b.budget_amount <= 0) return;
    budgeted += b.budget_amount;
    budgetedDays += 1;
    if ((spentByDate.get(b.date) ?? 0) <= b.budget_amount) daysWithinBudget += 1;
  });
  const spent = spendRows.reduce((acc, r) => acc + r.spent, 0);

  const inProgress = monthKey >= monthKeyOf(today);
  const daysElapsed = inProgress ? Math.max(0, days.filter((d) => d <= today).length) : days.length;

  return {
    month: monthKey,
    title: monthTitle(monthKey),
    from,
    to,
    daysInMonth: days.length,
    daysElapsed,
    inProgress,
    bricks,
    gratitudeDays: gratitude,
    successfulDays: days.filter((d) => successful.has(d)),
    reflectedDays: gratitude.length,
    longestSuccessStreak: longestStreak(successful, days),
    tasksTotal: taskTotals?.total ?? 0,
    tasksCompleted: completedTasks.length,
    completedTasks,
    timeSpentSeconds: taskTotals?.spent ?? 0,
    overtimeSeconds: taskTotals?.overtime ?? 0,
    onTimeTasks: completedTasks.filter((t) => t.overtime_seconds <= 0).length,
    bestDay,
    journalEntries,
    journalDays: new Set(journalEntries.map((j) => j.date)).size,
    spent,
    budgeted,
    budgetedDays,
    daysWithinBudget,
    categories,
  };
}

/**
 * The month whose fortress should be offered right now: in the last three
 * days of a month it is the current one; in the first seven days of a month
 * it is the one that just ended. Otherwise null (nothing to nudge about).
 */
export function fortressDueMonth(today: DateKey): MonthKey | null {
  const current = monthKeyOf(today);
  const dayOfMonth = Number(today.slice(8, 10));
  const lastDay = Number(endOfMonth(today).slice(8, 10));
  if (dayOfMonth >= lastDay - 2) return current;
  if (dayOfMonth <= 7) return previousMonthKey(current);
  return null;
}

/** Keeps the sentence on the Home nudge honest about which month it is. */
export function describeDueMonth(monthKey: MonthKey, today: DateKey): string {
  return monthKey === monthKeyOf(today) ? `${monthTitle(monthKey)} is wrapping up` : `${monthTitle(monthKey)} is complete`;
}

export function monthKeyForDate(d: Date): MonthKey {
  return monthKeyOf(toDateKey(d));
}
