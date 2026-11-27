import type { SQLiteDatabase } from 'expo-sqlite';

import { nowIso } from '@/db/client';
import type { DailyGratitude, DateKey } from '@/types';

export async function getGratitude(db: SQLiteDatabase, date: DateKey): Promise<DailyGratitude | null> {
  return db.getFirstAsync<DailyGratitude>('SELECT * FROM daily_gratitude WHERE date = ?', [date]);
}

export async function saveGratitude(
  db: SQLiteDatabase,
  input: { date: DateKey; items: [string, string, string]; wasSuccessfulDay: boolean },
): Promise<DailyGratitude> {
  await db.runAsync(
    `INSERT INTO daily_gratitude (date, item_1, item_2, item_3, was_successful_day, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       item_1 = excluded.item_1,
       item_2 = excluded.item_2,
       item_3 = excluded.item_3,
       was_successful_day = excluded.was_successful_day`,
    [
      input.date,
      input.items[0].trim(),
      input.items[1].trim(),
      input.items[2].trim(),
      input.wasSuccessfulDay ? 1 : 0,
      nowIso(),
    ],
  );
  const row = await getGratitude(db, input.date);
  if (!row) throw new Error('Gratitude upsert failed');
  return row;
}

export async function gratitudeByDateRange(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
): Promise<DailyGratitude[]> {
  return db.getAllAsync<DailyGratitude>(
    'SELECT * FROM daily_gratitude WHERE date BETWEEN ? AND ? ORDER BY date ASC',
    [from, to],
  );
}

export async function successfulDayCount(db: SQLiteDatabase, from: DateKey, to: DateKey): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM daily_gratitude WHERE was_successful_day = 1 AND date BETWEEN ? AND ?',
    [from, to],
  );
  return row?.n ?? 0;
}
