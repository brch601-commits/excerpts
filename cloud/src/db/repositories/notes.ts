import type { SQLiteDatabase } from 'expo-sqlite';

import { nowIso } from '@/db/client';
import type { Folder, MediaType, Note, NoteAttachment, NoteBlock, NoteKind } from '@/types';

/* ----------------------------- Folders ----------------------------- */

export async function listFolders(db: SQLiteDatabase): Promise<Folder[]> {
  return db.getAllAsync<Folder>('SELECT * FROM folders ORDER BY name COLLATE NOCASE ASC');
}

export async function createFolder(db: SQLiteDatabase, name: string, color: string): Promise<Folder> {
  const result = await db.runAsync(
    'INSERT INTO folders (name, color, created_at) VALUES (?, ?, ?)',
    [name.trim(), color, nowIso()],
  );
  const folder = await db.getFirstAsync<Folder>('SELECT * FROM folders WHERE id = ?', [
    result.lastInsertRowId,
  ]);
  if (!folder) throw new Error('Folder insert failed');
  return folder;
}

export async function updateFolder(
  db: SQLiteDatabase,
  id: number,
  patch: { name?: string; color?: string },
): Promise<void> {
  if (patch.name !== undefined) {
    await db.runAsync('UPDATE folders SET name = ? WHERE id = ?', [patch.name.trim(), id]);
  }
  if (patch.color !== undefined) {
    await db.runAsync('UPDATE folders SET color = ? WHERE id = ?', [patch.color, id]);
  }
}

/** Notes inside the folder are kept and become "Uncategorized" (ON DELETE SET NULL). */
export async function deleteFolder(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM folders WHERE id = ?', [id]);
}

export async function countNotesPerFolder(db: SQLiteDatabase, kind: NoteKind = 'note'): Promise<Map<number | null, number>> {
  const rows = await db.getAllAsync<{ folder_id: number | null; n: number }>(
    'SELECT folder_id, COUNT(*) AS n FROM notes WHERE kind = ? GROUP BY folder_id',
    [kind],
  );
  return new Map(rows.map((r) => [r.folder_id, r.n]));
}

/* ------------------------------ Notes ------------------------------ */

export type NotesFilter = { kind: 'all' } | { kind: 'uncategorized' } | { kind: 'folder'; id: number };

export async function listNotes(
  db: SQLiteDatabase,
  filter: NotesFilter,
  query = '',
  kind: NoteKind = 'note',
): Promise<Note[]> {
  const where: string[] = ['kind = ?'];
  const params: (string | number)[] = [kind];
  if (filter.kind === 'uncategorized') where.push('folder_id IS NULL');
  if (filter.kind === 'folder') {
    where.push('folder_id = ?');
    params.push(filter.id);
  }
  const q = query.trim();
  if (q) {
    where.push('(title LIKE ? OR plain_text_preview LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  const sql = `SELECT * FROM notes ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY updated_at DESC`;
  return db.getAllAsync<Note>(sql, params);
}

export async function getNote(db: SQLiteDatabase, id: number): Promise<Note | null> {
  return db.getFirstAsync<Note>('SELECT * FROM notes WHERE id = ?', [id]);
}

export function blocksToPreview(blocks: NoteBlock[]): string {
  return blocks
    .map((b) => b.text.trim())
    .filter(Boolean)
    .join(' ')
    .slice(0, 240);
}

export async function createNote(
  db: SQLiteDatabase,
  input: { folder_id: number | null; title?: string; blocks?: NoteBlock[]; kind?: NoteKind },
): Promise<Note> {
  const ts = nowIso();
  const blocks = input.blocks ?? [];
  const result = await db.runAsync(
    `INSERT INTO notes (folder_id, kind, title, content_json, plain_text_preview, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [input.folder_id, input.kind ?? 'note', input.title ?? '', JSON.stringify(blocks), blocksToPreview(blocks), ts, ts],
  );
  const note = await getNote(db, result.lastInsertRowId);
  if (!note) throw new Error('Note insert failed');
  return note;
}

export async function saveNoteContent(
  db: SQLiteDatabase,
  id: number,
  title: string,
  blocks: NoteBlock[],
): Promise<void> {
  await db.runAsync(
    'UPDATE notes SET title = ?, content_json = ?, plain_text_preview = ?, updated_at = ? WHERE id = ?',
    [title, JSON.stringify(blocks), blocksToPreview(blocks), nowIso(), id],
  );
}

export async function moveNote(db: SQLiteDatabase, id: number, folderId: number | null): Promise<void> {
  await db.runAsync('UPDATE notes SET folder_id = ?, updated_at = ? WHERE id = ?', [
    folderId,
    nowIso(),
    id,
  ]);
}

export async function deleteNote(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM notes WHERE id = ?', [id]);
}

/** Checklist progress derived from the block content. */
export function checklistProgress(blocks: NoteBlock[]): { total: number; done: number; open: NoteBlock[] } {
  const items = blocks.filter((b) => b.type === 'check');
  const done = items.filter((b) => b.checked).length;
  return { total: items.length, done, open: items.filter((b) => !b.checked) };
}

export function parseBlocks(json: string): NoteBlock[] {
  try {
    const parsed = JSON.parse(json);
    if (Array.isArray(parsed)) return parsed as NoteBlock[];
  } catch {
    /* corrupt content falls through to an empty note */
  }
  return [];
}

/* --------------------------- Attachments --------------------------- */

export async function listNoteAttachments(db: SQLiteDatabase, noteId: number): Promise<NoteAttachment[]> {
  return db.getAllAsync<NoteAttachment>(
    'SELECT * FROM note_attachments WHERE note_id = ? ORDER BY created_at ASC',
    [noteId],
  );
}

export async function addNoteAttachment(
  db: SQLiteDatabase,
  input: { note_id: number; type: MediaType; local_uri: string; duration_seconds: number | null },
): Promise<NoteAttachment> {
  const result = await db.runAsync(
    `INSERT INTO note_attachments (note_id, type, local_uri, duration_seconds, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [input.note_id, input.type, input.local_uri, input.duration_seconds, nowIso()],
  );
  const row = await db.getFirstAsync<NoteAttachment>('SELECT * FROM note_attachments WHERE id = ?', [
    result.lastInsertRowId,
  ]);
  if (!row) throw new Error('Attachment insert failed');
  return row;
}

export async function deleteNoteAttachment(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM note_attachments WHERE id = ?', [id]);
}

export async function countAttachmentsPerNote(db: SQLiteDatabase): Promise<Map<number, { audio: number; image: number }>> {
  const rows = await db.getAllAsync<{ note_id: number; type: MediaType; n: number }>(
    'SELECT note_id, type, COUNT(*) AS n FROM note_attachments GROUP BY note_id, type',
  );
  const map = new Map<number, { audio: number; image: number }>();
  rows.forEach((r) => {
    const entry = map.get(r.note_id) ?? { audio: 0, image: 0 };
    if (r.type === 'audio' || r.type === 'image') entry[r.type] = r.n;
    map.set(r.note_id, entry);
  });
  return map;
}

/** Every media path referenced anywhere in the database (used for orphan cleanup). */
export async function allReferencedMediaPaths(db: SQLiteDatabase): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ local_uri: string }>(
    'SELECT local_uri FROM note_attachments UNION SELECT local_uri FROM journal_media',
  );
  return new Set(rows.map((r) => r.local_uri));
}
