import type { SQLiteDatabase } from 'expo-sqlite';

import { nowIso } from '@/db/client';
import type { DateKey, Task, TaskTimeLog, TimerMode } from '@/types';

export interface NewTaskInput {
  date: DateKey;
  title: string;
  notes?: string | null;
  allocated_seconds?: number;
  reminder_at?: string | null;
  shared_with_partner?: boolean;
  joint_pair_id?: string | null;
  planned_start?: string | null; // 'HH:MM'
}

export interface TaskPatch {
  date?: DateKey;
  title?: string;
  notes?: string | null;
  allocated_seconds?: number;
  reminder_at?: string | null;
  notification_id?: string | null;
  shared_with_partner?: boolean;
  joint_pair_id?: string | null;
  planned_start?: string | null;
}

export async function listTasksForDate(db: SQLiteDatabase, date: DateKey): Promise<Task[]> {
  return db.getAllAsync<Task>('SELECT * FROM tasks WHERE date = ? ORDER BY sort_order ASC, id ASC', [
    date,
  ]);
}

export async function getTask(db: SQLiteDatabase, id: number): Promise<Task | null> {
  return db.getFirstAsync<Task>('SELECT * FROM tasks WHERE id = ?', [id]);
}

export async function createTask(db: SQLiteDatabase, input: NewTaskInput): Promise<Task> {
  const ts = nowIso();
  const maxRow = await db.getFirstAsync<{ m: number | null }>(
    'SELECT MAX(sort_order) AS m FROM tasks WHERE date = ?',
    [input.date],
  );
  const sortOrder = (maxRow?.m ?? -1) + 1;
  const result = await db.runAsync(
    `INSERT INTO tasks (date, title, notes, allocated_seconds, reminder_at, sort_order, created_at, updated_at, shared_with_partner, joint_pair_id, planned_start)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.date,
      input.title.trim(),
      input.notes?.trim() || null,
      Math.max(0, Math.floor(input.allocated_seconds ?? 0)),
      input.reminder_at ?? null,
      sortOrder,
      ts,
      ts,
      input.shared_with_partner || input.joint_pair_id ? 1 : 0,
      input.joint_pair_id || null,
      input.planned_start || null,
    ],
  );
  const task = await getTask(db, result.lastInsertRowId);
  if (!task) throw new Error('Task insert failed');
  return task;
}

export async function updateTask(db: SQLiteDatabase, id: number, patch: TaskPatch): Promise<void> {
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  if (patch.date !== undefined) {
    sets.push('date = ?');
    params.push(patch.date);
  }
  if (patch.title !== undefined) {
    sets.push('title = ?');
    params.push(patch.title.trim());
  }
  if (patch.notes !== undefined) {
    sets.push('notes = ?');
    params.push(patch.notes?.trim() || null);
  }
  if (patch.allocated_seconds !== undefined) {
    sets.push('allocated_seconds = ?');
    params.push(Math.max(0, Math.floor(patch.allocated_seconds)));
  }
  if (patch.reminder_at !== undefined) {
    sets.push('reminder_at = ?');
    params.push(patch.reminder_at);
  }
  if (patch.notification_id !== undefined) {
    sets.push('notification_id = ?');
    params.push(patch.notification_id);
  }
  if (patch.shared_with_partner !== undefined) {
    sets.push('shared_with_partner = ?');
    params.push(patch.shared_with_partner ? 1 : 0);
  }
  if (patch.joint_pair_id !== undefined) {
    sets.push('joint_pair_id = ?');
    params.push(patch.joint_pair_id || null);
    if (patch.joint_pair_id) {
      sets.push('shared_with_partner = 1');
    }
  }
  if (patch.planned_start !== undefined) {
    sets.push('planned_start = ?');
    params.push(patch.planned_start || null);
  }
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  params.push(nowIso());
  params.push(id);
  await db.runAsync(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`, params);
}

export async function deleteTask(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM tasks WHERE id = ?', [id]);
}

export async function setTaskCompleted(
  db: SQLiteDatabase,
  id: number,
  completed: boolean,
): Promise<void> {
  const ts = nowIso();
  // Completing it yourself clears any "ticked by partner" mark.
  await db.runAsync(
    'UPDATE tasks SET is_completed = ?, completed_at = ?, completed_by = NULL, updated_at = ? WHERE id = ?',
    [completed ? 1 : 0, completed ? ts : null, ts, id],
  );
}

export async function reorderTasks(db: SQLiteDatabase, orderedIds: number[]): Promise<void> {
  const ts = nowIso();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await db.runAsync('UPDATE tasks SET sort_order = ?, updated_at = ? WHERE id = ?', [
        i,
        ts,
        orderedIds[i],
      ]);
    }
  });
}

export async function getRunningTask(db: SQLiteDatabase): Promise<Task | null> {
  return db.getFirstAsync<Task>(
    'SELECT * FROM tasks WHERE active_timer_started_at IS NOT NULL ORDER BY active_timer_started_at DESC LIMIT 1',
  );
}

export async function getRunningTasks(db: SQLiteDatabase): Promise<Task[]> {
  return db.getAllAsync<Task>('SELECT * FROM tasks WHERE active_timer_started_at IS NOT NULL');
}

export interface TimerStatePatch {
  active_timer_mode: TimerMode | null;
  active_timer_started_at: number | null;
  timer_notification_id: string | null;
  time_spent_seconds?: number;
  overtime_seconds?: number;
  is_overtime?: number;
}

export async function writeTimerState(
  db: SQLiteDatabase,
  id: number,
  patch: TimerStatePatch,
): Promise<void> {
  const sets = [
    'active_timer_mode = ?',
    'active_timer_started_at = ?',
    'timer_notification_id = ?',
    'updated_at = ?',
  ];
  const params: (string | number | null)[] = [
    patch.active_timer_mode,
    patch.active_timer_started_at,
    patch.timer_notification_id,
    nowIso(),
  ];
  if (patch.time_spent_seconds !== undefined) {
    sets.push('time_spent_seconds = ?');
    params.push(Math.max(0, Math.floor(patch.time_spent_seconds)));
  }
  if (patch.overtime_seconds !== undefined) {
    sets.push('overtime_seconds = ?');
    params.push(Math.max(0, Math.floor(patch.overtime_seconds)));
  }
  if (patch.is_overtime !== undefined) {
    sets.push('is_overtime = ?');
    params.push(patch.is_overtime);
  }
  params.push(id);
  await db.runAsync(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ?`, params);
}

export async function resetTaskTimer(db: SQLiteDatabase, id: number): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM task_time_logs WHERE task_id = ?', [id]);
    await db.runAsync(
      `UPDATE tasks SET time_spent_seconds = 0, overtime_seconds = 0, is_overtime = 0,
        active_timer_mode = NULL, active_timer_started_at = NULL, timer_notification_id = NULL,
        updated_at = ? WHERE id = ?`,
      [nowIso(), id],
    );
  });
}

export async function insertTimeLog(
  db: SQLiteDatabase,
  log: Omit<TaskTimeLog, 'id'>,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO task_time_logs (task_id, mode, allocated_seconds, duration_seconds, overtime_seconds, started_at, ended_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      log.task_id,
      log.mode,
      log.allocated_seconds,
      log.duration_seconds,
      log.overtime_seconds,
      log.started_at,
      log.ended_at,
    ],
  );
}

/** Every timer session of the tasks on a date, oldest first (for the day's timeline). */
export async function listTimeLogsForDate(db: SQLiteDatabase, date: DateKey): Promise<TaskTimeLog[]> {
  return db.getAllAsync<TaskTimeLog>(
    `SELECT l.* FROM task_time_logs l JOIN tasks t ON t.id = l.task_id WHERE t.date = ? ORDER BY l.started_at ASC`,
    [date],
  );
}

export async function listTimeLogs(db: SQLiteDatabase, taskId: number): Promise<TaskTimeLog[]> {
  return db.getAllAsync<TaskTimeLog>(
    'SELECT * FROM task_time_logs WHERE task_id = ? ORDER BY started_at ASC',
    [taskId],
  );
}

export interface DateCompletionRow {
  date: DateKey;
  total: number;
  completed: number;
}

export async function completionByDateRange(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
): Promise<DateCompletionRow[]> {
  return db.getAllAsync<DateCompletionRow>(
    `SELECT date, COUNT(*) AS total, SUM(is_completed) AS completed
     FROM tasks WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY date ASC`,
    [from, to],
  );
}

export interface DateTimeRow {
  date: DateKey;
  allocated: number;
  spent: number;
  overtime: number;
}

export async function timeByDateRange(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
): Promise<DateTimeRow[]> {
  return db.getAllAsync<DateTimeRow>(
    `SELECT date,
       SUM(allocated_seconds) AS allocated,
       SUM(time_spent_seconds) AS spent,
       SUM(overtime_seconds) AS overtime
     FROM tasks WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY date ASC`,
    [from, to],
  );
}

export async function countTrackedDays(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM (
       SELECT date FROM tasks
       UNION SELECT date FROM expenses
       UNION SELECT date FROM journal_entries
       UNION SELECT date FROM daily_gratitude
     )`,
  );
  return row?.n ?? 0;
}

export async function firstTrackedDate(db: SQLiteDatabase): Promise<DateKey | null> {
  const row = await db.getFirstAsync<{ d: string | null }>(
    `SELECT MIN(date) AS d FROM (
       SELECT date FROM tasks
       UNION SELECT date FROM expenses
       UNION SELECT date FROM journal_entries
       UNION SELECT date FROM daily_gratitude
     )`,
  );
  return row?.d ?? null;
}
