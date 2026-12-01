import { computeTimerSnapshot } from '@/services/timers';
import type { Task, TaskTimeLog } from '@/types';
import { format12h, parseTimeString, toTimeString } from '@/utils/dates';

/**
 * The day's timeline: for every task, the slot you planned (start time +
 * allocation) next to what actually happened (first timer start, finish,
 * minutes of focus). Pure functions — the screens only render.
 */

export type TimingStatus = 'done' | 'running' | 'paused' | 'not_started';

export interface TaskTiming {
  task: Task;
  /** 'HH:MM' you set out to start, if planned. */
  plannedStart: string | null;
  /** 'HH:MM' the planned slot ends (start + allocation), if both are known. */
  plannedEnd: string | null;
  /** When the first timer session started (or the running one), if ever. */
  actualStart: Date | null;
  /** When it was ticked done; otherwise the end of the last timer session. */
  actualEnd: Date | null;
  focusedSeconds: number;
  status: TimingStatus;
  /** Minutes between the planned and the actual start (positive = started late). */
  startDeltaMinutes: number | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 'HH:MM' + minutes, wrapping at midnight. */
export function addMinutesToTime(time: string, minutes: number): string {
  const { hour, minute } = parseTimeString(time);
  const total = (((hour * 60 + minute + Math.round(minutes)) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/** The next quarter hour after `now`, as 'HH:MM' — a sensible default for a planned start. */
export function nextQuarterHour(now = new Date()): string {
  const d = new Date(now.getTime());
  d.setSeconds(0, 0);
  const extra = 15 - (d.getMinutes() % 15);
  d.setMinutes(d.getMinutes() + (extra === 15 ? 0 : extra));
  return toTimeString(d);
}

function parseIso(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function buildTimeline(tasks: Task[], logs: TaskTimeLog[], now = Date.now()): TaskTiming[] {
  const byTask = new Map<number, TaskTimeLog[]>();
  logs.forEach((l) => byTask.set(l.task_id, [...(byTask.get(l.task_id) ?? []), l]));

  const rows: TaskTiming[] = tasks.map((task) => {
    const snap = computeTimerSnapshot(task, now);
    const sessions = (byTask.get(task.id) ?? []).slice().sort((a, b) => a.started_at.localeCompare(b.started_at));
    const firstLog = sessions[0] ? parseIso(sessions[0].started_at) : null;
    const running = task.active_timer_started_at ? new Date(task.active_timer_started_at) : null;
    const actualStart = firstLog && running ? (firstLog < running ? firstLog : running) : firstLog ?? running;
    const lastEnd = sessions.length ? parseIso(sessions[sessions.length - 1].ended_at) : null;
    const completedAt = parseIso(task.completed_at);
    const actualEnd = task.is_completed ? completedAt ?? lastEnd : running ? null : lastEnd;

    const plannedStart = task.planned_start || null;
    const plannedEnd = plannedStart && task.allocated_seconds > 0 ? addMinutesToTime(plannedStart, task.allocated_seconds / 60) : null;

    let status: TimingStatus = 'not_started';
    if (task.is_completed) status = 'done';
    else if (running) status = 'running';
    else if (snap.started) status = 'paused';

    let startDeltaMinutes: number | null = null;
    if (plannedStart && actualStart) {
      const { hour, minute } = parseTimeString(plannedStart);
      const planned = new Date(actualStart.getFullYear(), actualStart.getMonth(), actualStart.getDate(), hour, minute, 0, 0);
      startDeltaMinutes = Math.round((actualStart.getTime() - planned.getTime()) / 60000);
    }

    return { task, plannedStart, plannedEnd, actualStart, actualEnd, focusedSeconds: snap.elapsed, status, startDeltaMinutes };
  });

  // Planned slots first (by time), then tasks that merely happened (by actual start), then the rest in list order.
  const key = (r: TaskTiming) => r.plannedStart ?? (r.actualStart ? toTimeString(r.actualStart) : null);
  return rows.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka && kb && ka !== kb) return ka.localeCompare(kb);
    if (ka && !kb) return -1;
    if (!ka && kb) return 1;
    return a.task.sort_order - b.task.sort_order || a.task.id - b.task.id;
  });
}

export function formatSlot(start: string | null, end: string | null): string {
  if (!start) return '';
  return end ? `${format12h(start)} – ${format12h(end)}` : format12h(start);
}

export function formatActualSpan(t: TaskTiming): string {
  if (!t.actualStart) return t.status === 'done' ? 'ticked off without the timer' : 'not started';
  const from = format12h(toTimeString(t.actualStart));
  if (t.status === 'running') return `${from} – now`;
  if (t.actualEnd) return `${from} – ${format12h(toTimeString(t.actualEnd))}`;
  return `${from} – paused`;
}

export function formatStartDelta(minutes: number | null): string {
  if (minutes === null || Math.abs(minutes) < 1) return minutes === null ? '' : 'on time';
  const abs = Math.abs(minutes);
  const span = abs >= 60 ? `${Math.floor(abs / 60)}h ${abs % 60 ? `${abs % 60}m` : ''}`.trim() : `${abs} min`;
  return minutes > 0 ? `${span} late` : `${span} early`;
}
