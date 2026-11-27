import type { SQLiteDatabase } from 'expo-sqlite';

import { nowIso } from '@/db/client';
import type { DateKey, JournalEntry, JournalMedia, MediaType } from '@/types';

export async function getJournalEntry(db: SQLiteDatabase, date: DateKey): Promise<JournalEntry | null> {
  return db.getFirstAsync<JournalEntry>('SELECT * FROM journal_entries WHERE date = ?', [date]);
}

export async function getOrCreateJournalEntry(db: SQLiteDatabase, date: DateKey): Promise<JournalEntry> {
  const existing = await getJournalEntry(db, date);
  if (existing) return existing;
  const ts = nowIso();
  await db.runAsync(
    'INSERT OR IGNORE INTO journal_entries (date, text_content, created_at, updated_at) VALUES (?, ?, ?, ?)',
    [date, '', ts, ts],
  );
  const created = await getJournalEntry(db, date);
  if (!created) throw new Error('Journal insert failed');
  return created;
}

export async function saveJournalText(db: SQLiteDatabase, date: DateKey, text: string): Promise<void> {
  const entry = await getOrCreateJournalEntry(db, date);
  await db.runAsync('UPDATE journal_entries SET text_content = ?, updated_at = ? WHERE id = ?', [
    text,
    nowIso(),
    entry.id,
  ]);
}

export async function deleteJournalEntry(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM journal_entries WHERE id = ?', [id]);
}

export interface JournalTimelineRow extends JournalEntry {
  media_count: number;
  audio_count: number;
  image_count: number;
  has_gratitude: number;
}

export async function listJournalTimeline(db: SQLiteDatabase, limit = 120): Promise<JournalTimelineRow[]> {
  return db.getAllAsync<JournalTimelineRow>(
    `SELECT j.*,
       (SELECT COUNT(*) FROM journal_media m WHERE m.journal_entry_id = j.id) AS media_count,
       (SELECT COUNT(*) FROM journal_media m WHERE m.journal_entry_id = j.id AND m.type = 'audio') AS audio_count,
       (SELECT COUNT(*) FROM journal_media m WHERE m.journal_entry_id = j.id AND m.type = 'image') AS image_count,
       EXISTS (SELECT 1 FROM daily_gratitude g WHERE g.date = j.date) AS has_gratitude
     FROM journal_entries j
     WHERE LENGTH(TRIM(j.text_content)) > 0
        OR EXISTS (SELECT 1 FROM journal_media m WHERE m.journal_entry_id = j.id)
     ORDER BY j.date DESC
     LIMIT ?`,
    [limit],
  );
}

export async function listJournalMedia(db: SQLiteDatabase, entryId: number): Promise<JournalMedia[]> {
  return db.getAllAsync<JournalMedia>(
    'SELECT * FROM journal_media WHERE journal_entry_id = ? ORDER BY created_at ASC',
    [entryId],
  );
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
  await db.runAsync('UPDATE journal_entries SET updated_at = ? WHERE id = ?', [
    nowIso(),
    input.journal_entry_id,
  ]);
  const row = await db.getFirstAsync<JournalMedia>('SELECT * FROM journal_media WHERE id = ?', [
    result.lastInsertRowId,
  ]);
  if (!row) throw new Error('Journal media insert failed');
  return row;
}

export async function deleteJournalMedia(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM journal_media WHERE id = ?', [id]);
}
