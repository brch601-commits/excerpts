import type { SQLiteDatabase } from 'expo-sqlite';

import { nowIso } from '@/db/client';
import type { DateKey, JournalEntry, JournalMedia, MediaType } from '@/types';

/* ------------------------------ Entries ------------------------------ */

/** All entries written for a day, oldest first (each carries its own timestamp). */
export async function listEntriesForDate(db: SQLiteDatabase, date: DateKey): Promise<JournalEntry[]> {
  return db.getAllAsync<JournalEntry>(
    'SELECT * FROM journal_entries WHERE date = ? ORDER BY created_at ASC, id ASC',
    [date],
  );
}

export async function getEntry(db: SQLiteDatabase, id: number): Promise<JournalEntry | null> {
  return db.getFirstAsync<JournalEntry>('SELECT * FROM journal_entries WHERE id = ?', [id]);
}

export async function addEntry(db: SQLiteDatabase, date: DateKey, text: string): Promise<JournalEntry> {
  const ts = nowIso();
  const result = await db.runAsync(
    'INSERT INTO journal_entries (date, text_content, created_at, updated_at) VALUES (?, ?, ?, ?)',
    [date, text.trim(), ts, ts],
  );
  const row = await getEntry(db, result.lastInsertRowId);
  if (!row) throw new Error('Journal insert failed');
  return row;
}

export async function updateEntryText(db: SQLiteDatabase, id: number, text: string): Promise<void> {
  await db.runAsync('UPDATE journal_entries SET text_content = ?, updated_at = ? WHERE id = ?', [
    text.trim(),
    nowIso(),
    id,
  ]);
}

/** Media rows cascade; the caller deletes the files (see deleteMediaFiles). */
export async function deleteEntry(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM journal_entries WHERE id = ?', [id]);
}

/* ------------------------------ Timeline ----------------------------- */

export interface JournalDayRow {
  date: DateKey;
  entry_count: number;
  first_text: string;
  last_at: string;
  audio_count: number;
  image_count: number;
  video_count: number;
  has_gratitude: number;
}

/** One row per day that has at least one entry (text or media), newest day first. */
export async function listJournalTimeline(db: SQLiteDatabase, limit = 120): Promise<JournalDayRow[]> {
  return db.getAllAsync<JournalDayRow>(
    `SELECT j.date AS date,
       COUNT(*) AS entry_count,
       COALESCE((SELECT text_content FROM journal_entries f
                 WHERE f.date = j.date AND LENGTH(TRIM(f.text_content)) > 0
                 ORDER BY f.created_at ASC LIMIT 1), '') AS first_text,
       MAX(j.created_at) AS last_at,
       (SELECT COUNT(*) FROM journal_media m JOIN journal_entries e ON e.id = m.journal_entry_id
         WHERE e.date = j.date AND m.type = 'audio') AS audio_count,
       (SELECT COUNT(*) FROM journal_media m JOIN journal_entries e ON e.id = m.journal_entry_id
         WHERE e.date = j.date AND m.type = 'image') AS image_count,
       (SELECT COUNT(*) FROM journal_media m JOIN journal_entries e ON e.id = m.journal_entry_id
         WHERE e.date = j.date AND m.type = 'video') AS video_count,
       EXISTS (SELECT 1 FROM daily_gratitude g WHERE g.date = j.date) AS has_gratitude
     FROM journal_entries j
     WHERE LENGTH(TRIM(j.text_content)) > 0
        OR EXISTS (SELECT 1 FROM journal_media m WHERE m.journal_entry_id = j.id)
     GROUP BY j.date
     ORDER BY j.date DESC
     LIMIT ?`,
    [limit],
  );
}

/* ------------------------------- Media ------------------------------- */

export async function listJournalMedia(db: SQLiteDatabase, entryId: number): Promise<JournalMedia[]> {
  return db.getAllAsync<JournalMedia>(
    'SELECT * FROM journal_media WHERE journal_entry_id = ? ORDER BY created_at ASC',
    [entryId],
  );
}

/** Media for every entry of a day, keyed by entry id. */
export async function listJournalMediaForDate(db: SQLiteDatabase, date: DateKey): Promise<Map<number, JournalMedia[]>> {
  const rows = await db.getAllAsync<JournalMedia>(
    `SELECT m.* FROM journal_media m JOIN journal_entries e ON e.id = m.journal_entry_id
     WHERE e.date = ? ORDER BY m.created_at ASC`,
    [date],
  );
  const map = new Map<number, JournalMedia[]>();
  rows.forEach((m) => {
    const list = map.get(m.journal_entry_id) ?? [];
    list.push(m);
    map.set(m.journal_entry_id, list);
  });
  return map;
}

export async function addJournalMedia(
  db: SQLiteDatabase,
  input: { journal_entry_id: number; type: MediaType; local_uri: string; duration_seconds: number | null },
): Promise<JournalMedia> {
  const result = await db.runAsync(
    `INSERT INTO journal_media (journal_entry_id, type, local_uri, duration_seconds, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [input.journal_entry_id, input.type, input.local_uri, input.duration_seconds, nowIso()],
  );
  await db.runAsync('UPDATE journal_entries SET updated_at = ? WHERE id = ?', [nowIso(), input.journal_entry_id]);
  const row = await db.getFirstAsync<JournalMedia>('SELECT * FROM journal_media WHERE id = ?', [
    result.lastInsertRowId,
  ]);
  if (!row) throw new Error('Journal media insert failed');
  return row;
}

export async function deleteJournalMedia(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM journal_media WHERE id = ?', [id]);
}
