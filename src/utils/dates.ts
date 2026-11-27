import type { DateKey } from '@/types';

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** Local-time calendar key YYYY-MM-DD for the given Date (default: now). */
export function toDateKey(d: Date = new Date()): DateKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayKey(): DateKey {
  return toDateKey(new Date());
}

/** Parses YYYY-MM-DD as a *local* date at midnight. */
export function fromDateKey(key: DateKey): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
}

export function isValidDateKey(key: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(key) && !Number.isNaN(fromDateKey(key).getTime());
}

export function addDays(key: DateKey, days: number): DateKey {
  const d = fromDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export function addMonths(key: DateKey, months: number): DateKey {
  const d = fromDateKey(key);
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  return toDateKey(d);
}

export function diffDays(a: DateKey, b: DateKey): number {
  const ms = fromDateKey(b).getTime() - fromDateKey(a).getTime();
  return Math.round(ms / 86_400_000);
}

/** Monday-first week start. */
export function startOfWeek(key: DateKey): DateKey {
  const d = fromDateKey(key);
  const dow = (d.getDay() + 6) % 7; // 0 = Monday
  d.setDate(d.getDate() - dow);
  return toDateKey(d);
}

export function endOfWeek(key: DateKey): DateKey {
  return addDays(startOfWeek(key), 6);
}

export function startOfMonth(key: DateKey): DateKey {
  return `${key.slice(0, 7)}-01`;
}

export function endOfMonth(key: DateKey): DateKey {
  const d = fromDateKey(key);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return toDateKey(last);
}

export function daysInMonth(key: DateKey): number {
  const d = fromDateKey(key);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

/** Every DateKey from `from` to `to` inclusive. */
export function eachDay(from: DateKey, to: DateKey): DateKey[] {
  const out: DateKey[] = [];
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 4000) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return out;
}

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const MONTH_SHORT = MONTH_LONG.map((m) => m.slice(0, 3));

/** "Fri, 27 Nov" */
export function formatDayLabel(key: DateKey): string {
  const d = fromDateKey(key);
  const dow = WEEKDAY_SHORT[(d.getDay() + 6) % 7];
  return `${dow}, ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}

/** "Friday, 27 November 2026" */
export function formatDayLong(key: DateKey): string {
  const d = fromDateKey(key);
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return `${days[d.getDay()]}, ${d.getDate()} ${MONTH_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

/** "November 2026" */
export function formatMonthTitle(key: DateKey): string {
  const d = fromDateKey(key);
  return `${MONTH_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

export function relativeDayLabel(key: DateKey, today: DateKey): string {
  const diff = diffDays(today, key);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return formatDayLabel(key);
}

/** Builds a 6x7 month grid (Monday-first) of DateKeys including leading/trailing days. */
export function buildMonthGrid(monthKey: DateKey): DateKey[][] {
  const first = startOfMonth(monthKey);
  const gridStart = startOfWeek(first);
  const weeks: DateKey[][] = [];
  let cursor = gridStart;
  for (let w = 0; w < 6; w += 1) {
    const week: DateKey[] = [];
    for (let d = 0; d < 7; d += 1) {
      week.push(cursor);
      cursor = addDays(cursor, 1);
    }
    weeks.push(week);
  }
  return weeks;
}

/** "HH:MM" (24h) from a Date */
export function toTimeString(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseTimeString(value: string): { hour: number; minute: number } {
  const [h, m] = value.split(':').map((v) => parseInt(v, 10));
  return {
    hour: Number.isFinite(h) ? Math.min(23, Math.max(0, h)) : 21,
    minute: Number.isFinite(m) ? Math.min(59, Math.max(0, m)) : 0,
  };
}

/** Local Date for a DateKey at HH:MM */
export function combineDateAndTime(key: DateKey, time: string): Date {
  const { hour, minute } = parseTimeString(time);
  const d = fromDateKey(key);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export function format12h(time: string): string {
  const { hour, minute } = parseTimeString(time);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${pad(minute)} ${suffix}`;
}

export function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return format12h(toTimeString(d));
}

/** Milliseconds until the next local midnight (+1s safety). */
export function msUntilNextMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}
