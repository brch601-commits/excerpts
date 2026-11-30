import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as MailComposer from 'expo-mail-composer';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { nowIso } from '@/db/client';
import { allReferencedMediaPaths } from '@/db/repositories/notes';
import { updateTask } from '@/db/repositories/tasks';
import { ensureMediaDirectories, mediaFileExists } from '@/services/media';
import { scheduleTaskReminder } from '@/services/notifications';
import type { Task } from '@/types';

/**
 * Cloud backup without a cloud: the whole database plus every recording and
 * photo is packed into one .zip and handed to the phone's mail app (Gmail),
 * addressed to the user's own inbox. Excerpts itself never opens a network
 * connection — the mail app does the sending.
 *
 * Restore reads such a zip (or the bare JSON) back in, replacing local data.
 */

export const BACKUP_FORMAT = 'excerpts-backup';
export const BACKUP_VERSION = 1;

/** Tables in dependency order (parents before children). */
const TABLES = [
  'user_profile',
  'app_settings',
  'daily_quote_history',
  'folders',
  'tasks',
  'task_time_logs',
  'notes',
  'note_attachments',
  'journal_entries',
  'journal_media',
  'daily_budgets',
  'expenses',
  'daily_gratitude',
] as const;

type TableName = (typeof TABLES)[number];
type Row = Record<string, string | number | null>;

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  version: number;
  created_at: string;
  app_version: string;
  tables: Record<TableName, Row[]>;
  media: string[]; // relative paths included in the zip
}

/** Settings that describe this device, not the user's data. */
const DEVICE_ONLY_SETTINGS = new Set([
  'end_of_day_notification_id',
  'eod_prompted_date',
  'upsell_shown_date',
  'morning_notification_id',
  'fortress_notification_id',
  'fortress_notification_month',
  'account_email',
  'account_provider',
  'premium_checked_at',
]);

export async function exportManifest(db: SQLiteDatabase, appVersion: string): Promise<BackupManifest> {
  const tables = {} as Record<TableName, Row[]>;
  for (const table of TABLES) {
    tables[table] = await db.getAllAsync<Row>(`SELECT * FROM ${table}`);
  }
  const referenced = await allReferencedMediaPaths(db);
  const media = [...referenced].filter((p) => mediaFileExists(p));
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, created_at: nowIso(), app_version: appVersion, tables, media };
}

export interface BackupFile {
  uri: string;
  name: string;
  bytes: number;
  mediaCount: number;
}

/** Builds excerpts-backup-YYYY-MM-DD.zip in the cache directory. */
export async function buildBackupZip(db: SQLiteDatabase, appVersion: string, includeMedia = true): Promise<BackupFile> {
  ensureMediaDirectories();
  const manifest = await exportManifest(db, appVersion);
  const files: Record<string, Uint8Array> = {};
  let mediaCount = 0;
  if (includeMedia) {
    for (const relative of manifest.media) {
      try {
        const bytes = await new File(Paths.document, relative).bytes();
        files[relative] = bytes;
        mediaCount += 1;
      } catch {
        /* unreadable file: skip, the row survives */
      }
    }
  } else {
    manifest.media = [];
  }
  files['excerpts.json'] = strToU8(JSON.stringify(manifest));
  const zipped = zipSync(files, { level: 6 });

  const dir = new Directory(Paths.cache, 'backups');
  try {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  } catch {
    /* exists */
  }
  const name = `excerpts-backup-${manifest.created_at.slice(0, 10)}.zip`;
  const file = new File(dir, name);
  try {
    if (file.exists) file.delete();
  } catch {
    /* ignore */
  }
  file.write(zipped);
  return { uri: file.uri, name, bytes: zipped.byteLength, mediaCount };
}

export type SendOutcome = 'sent' | 'saved' | 'cancelled' | 'shared' | 'unavailable';

/** Opens the mail app with the backup attached. Falls back to the share sheet. */
export async function sendBackupByEmail(backup: BackupFile, email: string, displayName: string): Promise<SendOutcome> {
  const subject = `Excerpts backup · ${backup.name.replace('excerpts-backup-', '').replace('.zip', '')}`;
  const body = [
    `Hi ${displayName || 'there'},`,
    '',
    'Attached is your Excerpts backup (database + recordings + photos).',
    'To restore on any phone: open Excerpts → Settings → Account → Restore from file, and pick this file.',
    '',
    `Backup size: ${(backup.bytes / (1024 * 1024)).toFixed(1)} MB · ${backup.mediaCount} media file${backup.mediaCount === 1 ? '' : 's'}.`,
  ].join('\n');

  try {
    if (await MailComposer.isAvailableAsync()) {
      const result = await MailComposer.composeAsync({
        recipients: email ? [email] : [],
        subject,
        body,
        attachments: [backup.uri],
      });
      if (result.status === MailComposer.MailComposerStatus.SENT) return 'sent';
      if (result.status === MailComposer.MailComposerStatus.SAVED) return 'saved';
      if (result.status === MailComposer.MailComposerStatus.CANCELLED) return 'cancelled';
    }
  } catch {
    /* fall through to the share sheet */
  }
  try {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(backup.uri, { mimeType: 'application/zip', dialogTitle: 'Send Excerpts backup', UTI: 'public.zip-archive' });
      return 'shared';
    }
  } catch {
    /* ignore */
  }
  return 'unavailable';
}

/* ------------------------------- Restore ------------------------------- */

export interface RestoreSummary {
  tasks: number;
  notes: number;
  journalEntries: number;
  expenses: number;
  mediaFiles: number;
  createdAt: string;
}

export async function pickBackupFile(): Promise<{ uri: string; name: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/zip', 'application/json', 'application/octet-stream', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets || result.assets.length === 0) return null;
  return { uri: result.assets[0].uri, name: result.assets[0].name ?? 'backup' };
}

function parseManifest(json: string): BackupManifest {
  const parsed = JSON.parse(json) as Partial<BackupManifest>;
  if (parsed.format !== BACKUP_FORMAT || !parsed.tables) throw new Error('This file is not an Excerpts backup.');
  if ((parsed.version ?? 0) > BACKUP_VERSION) throw new Error('This backup was made by a newer version of Excerpts.');
  return parsed as BackupManifest;
}

/** Reads a .zip or .json backup from a picked uri. */
export async function readBackup(uri: string): Promise<{ manifest: BackupManifest; media: Record<string, Uint8Array> }> {
  const file = new File(uri);
  const bytes = await file.bytes();
  // ZIP local-file header magic "PK\x03\x04"
  if (bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const entries = unzipSync(bytes);
    const manifestBytes = entries['excerpts.json'];
    if (!manifestBytes) throw new Error('The zip does not contain excerpts.json.');
    const manifest = parseManifest(strFromU8(manifestBytes));
    const media: Record<string, Uint8Array> = {};
    for (const [name, data] of Object.entries(entries)) {
      if (name.startsWith('media/') && !name.endsWith('/')) media[name] = data;
    }
    return { manifest, media };
  }
  return { manifest: parseManifest(strFromU8(bytes)), media: {} };
}

function columnsOf(rows: Row[]): string[] {
  const cols = new Set<string>();
  rows.forEach((r) => Object.keys(r).forEach((k) => cols.add(k)));
  return [...cols];
}

/**
 * Replaces all local data with the backup. Runs in one transaction; media
 * files are written afterwards. Timer state and notification ids are reset
 * because they belonged to the old device.
 */
export async function restoreBackup(
  db: SQLiteDatabase,
  payload: { manifest: BackupManifest; media: Record<string, Uint8Array> },
): Promise<RestoreSummary> {
  const { manifest, media } = payload;
  const existingColumns = new Map<TableName, Set<string>>();
  for (const table of TABLES) {
    const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    existingColumns.set(table, new Set(info.map((c) => c.name)));
  }

  await db.execAsync('PRAGMA foreign_keys = OFF;');
  try {
    await db.withTransactionAsync(async () => {
      for (const table of [...TABLES].reverse()) {
        if (table === 'user_profile') continue;
        await db.execAsync(`DELETE FROM ${table}`);
      }
      for (const table of TABLES) {
        const rows = manifest.tables[table] ?? [];
        const allowed = existingColumns.get(table) ?? new Set<string>();
        if (table === 'user_profile') {
          const row = rows[0];
          if (row && typeof row.display_name === 'string') {
            await db.runAsync('UPDATE user_profile SET display_name = ? WHERE id = 1', [row.display_name]);
          }
          continue;
        }
        if (table === 'app_settings') {
          for (const row of rows) {
            if (typeof row.key !== 'string' || DEVICE_ONLY_SETTINGS.has(row.key)) continue;
            await db.runAsync(
              'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
              [row.key, String(row.value ?? '')],
            );
          }
          continue;
        }
        if (rows.length === 0) continue;
        const cols = columnsOf(rows).filter((c) => allowed.has(c));
        if (cols.length === 0) continue;
        const placeholders = cols.map(() => '?').join(', ');
        const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;
        for (const row of rows) {
          const values = cols.map((c) => {
            let v = row[c] ?? null;
            if (table === 'tasks') {
              if (c === 'active_timer_started_at' || c === 'notification_id' || c === 'timer_notification_id') v = null;
            }
            return v;
          });
          await db.runAsync(sql, values);
        }
      }
    });
  } finally {
    await db.execAsync('PRAGMA foreign_keys = ON;');
  }

  ensureMediaDirectories();
  let mediaFiles = 0;
  for (const [relative, bytes] of Object.entries(media)) {
    try {
      const target = new File(Paths.document, relative);
      const parent = new Directory(Paths.document, relative.split('/').slice(0, -1).join('/'));
      if (!parent.exists) parent.create({ intermediates: true, idempotent: true });
      if (target.exists) target.delete();
      target.write(bytes);
      mediaFiles += 1;
    } catch {
      /* skip unwritable file */
    }
  }

  // Re-arm future task reminders on this device.
  const future = await db.getAllAsync<Task>(
    "SELECT * FROM tasks WHERE reminder_at IS NOT NULL AND is_completed = 0 AND reminder_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
  );
  for (const task of future) {
    const id = await scheduleTaskReminder(task);
    await updateTask(db, task.id, { notification_id: id });
  }

  return {
    tasks: manifest.tables.tasks?.length ?? 0,
    notes: manifest.tables.notes?.length ?? 0,
    journalEntries: manifest.tables.journal_entries?.length ?? 0,
    expenses: manifest.tables.expenses?.length ?? 0,
    mediaFiles,
    createdAt: manifest.created_at,
  };
}
