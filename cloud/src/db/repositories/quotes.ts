import type { SQLiteDatabase } from 'expo-sqlite';

import { nowIso } from '@/db/client';
import type { DailyQuoteHistory, DateKey } from '@/types';

export async function getQuoteHistoryForDate(
  db: SQLiteDatabase,
  date: DateKey,
): Promise<DailyQuoteHistory | null> {
  return db.getFirstAsync<DailyQuoteHistory>('SELECT * FROM daily_quote_history WHERE date = ?', [
    date,
  ]);
}

export async function insertQuoteHistory(
  db: SQLiteDatabase,
  date: DateKey,
  quoteId: number,
): Promise<void> {
  await db.runAsync(
    'INSERT OR IGNORE INTO daily_quote_history (date, quote_id, displayed_at) VALUES (?, ?, ?)',
    [date, quoteId, nowIso()],
  );
}

export async function listRecentQuoteHistory(db: SQLiteDatabase, limit = 30): Promise<DailyQuoteHistory[]> {
  return db.getAllAsync<DailyQuoteHistory>(
    'SELECT * FROM daily_quote_history ORDER BY date DESC LIMIT ?',
    [limit],
  );
}
