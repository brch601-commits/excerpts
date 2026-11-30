import type { SQLiteDatabase } from 'expo-sqlite';

import {
  getRunningTasks,
  getTask,
  insertTimeLog,
  resetTaskTimer as resetTaskTimerRow,
  setTaskCompleted,
  updateTask,
  writeTimerState,
} from '@/db/repositories/tasks';
import { cancelNotification, scheduleTaskReminder, scheduleTimerExpiry } from '@/services/notifications';
import { dismissRunningTimerNotification, showRunningTimerNotification } from '@/services/timerNotification';
import type { Task, TimerMode } from '@/types';
import { formatDuration, formatOvertime } from '@/utils/format';

/**
 * Timestamp-based timer engine.
 *
 * A running timer stores only `active_timer_started_at` (epoch ms) plus the
 * seconds accumulated before the current run (`time_spent_seconds`). Elapsed
 * time is always derived from the wall clock, so locking the screen, killing
 * the JS thread or backgrounding the app for an hour cannot drift the result.
 */

export interface TimerSnapshot {
  running: boolean;
  mode: TimerMode;
  elapsed: number;
  remaining: number; // seconds left before overtime (0 in stopwatch mode / when over)
  overtime: number; // seconds past the allocation (countdown mode only)
  isOvertime: boolean;
  started: boolean; // has any time ever been logged
  display: string; // text for the inline badge
}

export function effectiveMode(task: Pick<Task, 'active_timer_mode' | 'allocated_seconds'>): TimerMode {
  if (task.active_timer_mode) return task.active_timer_mode;
  return task.allocated_seconds > 0 ? 'countdown' : 'stopwatch';
}

export function elapsedSeconds(task: Task, now = Date.now()): number {
  const base = Math.max(0, task.time_spent_seconds);
  if (task.active_timer_started_at) {
    return base + Math.max(0, (now - task.active_timer_started_at) / 1000);
  }
  return base;
}

export function computeTimerSnapshot(task: Task, now = Date.now()): TimerSnapshot {
  const mode = effectiveMode(task);
  const running = task.active_timer_started_at !== null && task.active_timer_started_at !== undefined;
  const elapsed = elapsedSeconds(task, now);
  const started = elapsed > 0 || running;

  if (mode === 'stopwatch' || task.allocated_seconds <= 0) {
    return {
      running,
      mode: 'stopwatch',
      elapsed,
      remaining: 0,
      overtime: 0,
      isOvertime: false,
      started,
      display: formatDuration(elapsed),
    };
  }

  const remaining = task.allocated_seconds - elapsed;
  const isOvertime = started && remaining <= 0;
  const overtime = isOvertime ? -remaining : 0;
  return {
    running,
    mode: 'countdown',
    elapsed,
    remaining: Math.max(0, remaining),
    overtime,
    isOvertime,
    started,
    display: isOvertime
      ? formatOvertime(overtime)
      : formatDuration(started ? Math.ceil(remaining) : task.allocated_seconds),
  };
}

/** Persists a running segment into the task row and the time-log table. */
async function closeRunningSegment(db: SQLiteDatabase, task: Task, now: number): Promise<Task> {
  if (!task.active_timer_started_at) return task;
  const mode = effectiveMode(task);
  const segmentSeconds = Math.max(0, Math.round((now - task.active_timer_started_at) / 1000));
  const totalSpent = Math.max(0, task.time_spent_seconds) + segmentSeconds;
  const overtimeTotal =
    mode === 'countdown' && task.allocated_seconds > 0 ? Math.max(0, totalSpent - task.allocated_seconds) : 0;
  const previousOvertime = Math.max(0, task.overtime_seconds);
  const segmentOvertime = Math.max(0, overtimeTotal - previousOvertime);

  await cancelNotification(task.timer_notification_id);
  dismissRunningTimerNotification().catch(() => undefined);

  await db.withTransactionAsync(async () => {
    await insertTimeLog(db, {
      task_id: task.id,
      mode,
      allocated_seconds: task.allocated_seconds,
      duration_seconds: segmentSeconds,
      overtime_seconds: segmentOvertime,
      started_at: new Date(task.active_timer_started_at as number).toISOString(),
      ended_at: new Date(now).toISOString(),
    });
    await writeTimerState(db, task.id, {
      active_timer_mode: mode,
      active_timer_started_at: null,
      timer_notification_id: null,
      time_spent_seconds: totalSpent,
      overtime_seconds: overtimeTotal,
      is_overtime: overtimeTotal > 0 ? 1 : 0,
    });
  });

  const fresh = await getTask(db, task.id);
  return fresh ?? task;
}

/** Pauses every running timer except `exceptId` so focus stays on one task. */
export async function pauseAllTimers(db: SQLiteDatabase, exceptId?: number): Promise<void> {
  const running = await getRunningTasks(db);
  const now = Date.now();
  for (const task of running) {
    if (task.id === exceptId) continue;
    await closeRunningSegment(db, task, now);
  }
}

export async function pauseTaskTimer(db: SQLiteDatabase, taskId: number): Promise<Task | null> {
  const task = await getTask(db, taskId);
  if (!task) return null;
  if (!task.active_timer_started_at) return task;
  return closeRunningSegment(db, task, Date.now());
}

/**
 * Starts (or resumes) the timer. Any other running timer is auto-paused first.
 * In countdown mode a local notification is scheduled for the exact second the
 * allocation runs out so the alert fires even when the app is backgrounded.
 */
export async function startTaskTimer(
  db: SQLiteDatabase,
  taskId: number,
  modeOverride?: TimerMode,
): Promise<Task | null> {
  const task = await getTask(db, taskId);
  if (!task || task.is_completed) return task;
  if (task.active_timer_started_at) return task;

  await pauseAllTimers(db, taskId);

  const mode: TimerMode = modeOverride ?? effectiveMode(task);
  const now = Date.now();
  let notificationId: string | null = null;

  if (mode === 'countdown' && task.allocated_seconds > 0) {
    const remaining = task.allocated_seconds - task.time_spent_seconds;
    if (remaining > 0) {
      notificationId = await scheduleTimerExpiry(task, new Date(now + remaining * 1000));
    }
  }

  await writeTimerState(db, task.id, {
    active_timer_mode: mode,
    active_timer_started_at: now,
    timer_notification_id: notificationId,
  });
  const started = await getTask(db, task.id);
  if (started) showRunningTimerNotification(started, computeTimerSnapshot(started), { prompt: true }).catch(() => undefined);
  return started;
}

export async function toggleTaskTimer(db: SQLiteDatabase, taskId: number): Promise<Task | null> {
  const task = await getTask(db, taskId);
  if (!task) return null;
  if (task.active_timer_started_at) return pauseTaskTimer(db, taskId);
  return startTaskTimer(db, taskId);
}

/** Switches the mode; a running timer is paused first so segments stay clean. */
export async function switchTimerMode(
  db: SQLiteDatabase,
  taskId: number,
  mode: TimerMode,
): Promise<Task | null> {
  let task = await getTask(db, taskId);
  if (!task) return null;
  if (task.active_timer_started_at) {
    task = (await closeRunningSegment(db, task, Date.now())) ?? task;
  }
  await writeTimerState(db, task.id, {
    active_timer_mode: mode,
    active_timer_started_at: null,
    timer_notification_id: null,
    overtime_seconds:
      mode === 'countdown' && task.allocated_seconds > 0
        ? Math.max(0, task.time_spent_seconds - task.allocated_seconds)
        : 0,
    is_overtime:
      mode === 'countdown' && task.allocated_seconds > 0 && task.time_spent_seconds > task.allocated_seconds
        ? 1
        : 0,
  });
  return getTask(db, task.id);
}

export async function resetTaskTimer(db: SQLiteDatabase, taskId: number): Promise<Task | null> {
  const task = await getTask(db, taskId);
  if (!task) return null;
  await cancelNotification(task.timer_notification_id);
  dismissRunningTimerNotification().catch(() => undefined);
  await resetTaskTimerRow(db, taskId);
  return getTask(db, taskId);
}

/** Completing a task stops its timer and silences its reminder. */
export async function setTaskCompletion(
  db: SQLiteDatabase,
  taskId: number,
  completed: boolean,
): Promise<Task | null> {
  let task = await getTask(db, taskId);
  if (!task) return null;
  if (completed && task.active_timer_started_at) {
    task = await closeRunningSegment(db, task, Date.now());
  }
  await setTaskCompleted(db, taskId, completed);

  if (completed) {
    await cancelNotification(task.notification_id);
    await updateTask(db, taskId, { notification_id: null });
  } else if (task.reminder_at && new Date(task.reminder_at).getTime() > Date.now()) {
    const id = await scheduleTaskReminder({ id: taskId, title: task.title, reminder_at: task.reminder_at });
    await updateTask(db, taskId, { notification_id: id });
  }
  return getTask(db, taskId);
}

/**
 * Re-syncs a task's reminder notification after its title/time changed.
 * Returns the notification id that is now scheduled (or null).
 */
export async function syncTaskReminder(db: SQLiteDatabase, taskId: number): Promise<string | null> {
  const task = await getTask(db, taskId);
  if (!task) return null;
  await cancelNotification(task.notification_id);
  let id: string | null = null;
  if (!task.is_completed && task.reminder_at) {
    id = await scheduleTaskReminder(task);
  }
  await updateTask(db, taskId, { notification_id: id });
  return id;
}

/** Cancels everything scheduled for a task before it is deleted. */
export async function cancelTaskNotifications(task: Task): Promise<void> {
  await cancelNotification(task.notification_id);
  await cancelNotification(task.timer_notification_id);
}
