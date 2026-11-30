import type { SQLiteDatabase } from 'expo-sqlite';

import { SYNC_TABLES, SYNC_TABLE_BY_NAME, type SyncScope, type SyncTable } from '@/sync/tables';

/**
 * Local-first sync.
 *
 * SQLite on the phone is the source of truth; every change is logged by
 * triggers into `sync_changes` (see tables.ts). A sync round:
 *
 *   1. PUSH   collapse the change log to one entry per row, load each row,
 *             swap integer foreign keys for the parents' uuids, upload any
 *             media file the row refers to, and send the batch. The server
 *             keeps the newest version of each row (last-write-wins by the
 *             client timestamp) and returns the rows it kept instead, which
 *             are applied locally straight away.
 *   2. PULL   fetch everything the server changed since our cursor, apply it
 *             (upsert / delete, parents resolved back to local ids), and move
 *             the cursor. Rows whose parent has not arrived yet wait in
 *             `sync_deferred` and are retried on the next round.
 *   3. MEDIA  download files referenced by rows we received, retry uploads.
 *
 * The engine never needs the app's code paths to know about sync: triggers
 * capture every write, and remote rows are applied by plain SQL. Echoes of
 * our own applies are removed from the change log right after applying.
 */

export interface PushRow {
  table_name: string;
  row_uuid: string;
  data: Record<string, unknown> | null;
  updated_at: string;
  deleted: boolean;
}

export const SCOPES: SyncScope[] = ['user', 'joint'];
const cursorKey = (scope: SyncScope) => (scope === 'user' ? 'pull_cursor' : 'pull_cursor_joint');

export interface ServerRow {
  table_name: string;
  row_uuid: string;
  data: Record<string, unknown> | null;
  updated_at: string;
  deleted_at: string | null;
  server_updated_at: string;
}

export interface SyncServer {
  /** scope 'user': the account's own rows; 'joint': rows shared with a partner (pair). */
  push(rows: PushRow[], scope: SyncScope): Promise<{ accepted: number; rejected: ServerRow[] }>;
  pull(since: string, limit: number, scope: SyncScope): Promise<ServerRow[]>;
  uploadMedia(remotePath: string, localRelativePath: string): Promise<void>;
  downloadMedia(remotePath: string, localRelativePath: string): Promise<void>;
}

export interface SyncFiles {
  exists(relativePath: string): boolean;
  /** Removes a local copy (used for journal videos once they are safely in the cloud). */
  remove?(relativePath: string): void;
}

export interface SyncHooks {
  /** Called inside the apply transaction for tasks that arrived with a future reminder and no local notification. */
  scheduleReminder?: (task: { id: number; title: string; reminder_at: string }) => Promise<string | null>;
  /** When true, a journal video's local file is deleted right after it has been uploaded (it streams from the cloud). */
  discardUploadedVideos?: () => boolean;
}

export interface SyncDeps {
  db: SQLiteDatabase;
  server: SyncServer;
  files: SyncFiles;
  userId: string;
  hooks?: SyncHooks;
  now?: () => string;
}

export interface SyncReport {
  pushed: number;
  rejected: number;
  pulled: number;
  applied: number;
  deleted: number;
  deferred: number;
  mediaUploaded: number;
  mediaDownloaded: number;
  errors: string[];
}

const PUSH_BATCH = 200;
const PULL_PAGE = 500;
const EPOCH = '1970-01-01T00:00:00.000Z';

const isoNow = () => new Date().toISOString();

/* ----------------------------------------------------------------- state */

export async function getSyncState(db: SQLiteDatabase, key: string): Promise<string> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM sync_state WHERE key = ?', [key]);
  return row?.value ?? '';
}

export async function setSyncState(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync('INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
}

export async function pendingChangeCount(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>("SELECT COUNT(DISTINCT table_name || ':' || row_uuid) AS n FROM sync_changes");
  return row?.n ?? 0;
}

/* ------------------------------------------------------------- serialize */

function remotePathFor(userId: string, table: string, uuid: string, localUri: string): string {
  const base = localUri.split('/').pop() ?? 'file';
  return `${userId}/${table}/${uuid}/${base}`;
}

async function serializeRow(db: SQLiteDatabase, cfg: SyncTable, row: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const data: Record<string, unknown> = {};
  for (const col of cfg.columns) data[col] = row[col] ?? null;
  for (const link of cfg.parents ?? []) {
    const localId = row[link.column];
    if (localId === null || localId === undefined) {
      if (link.nullable) {
        data[link.payloadKey] = null;
        continue;
      }
      return null; // orphan; nothing to push
    }
    const parent = await db.getFirstAsync<{ uuid: string | null }>(`SELECT uuid FROM ${link.table} WHERE id = ?`, [localId as number]);
    if (!parent?.uuid) return null; // parent not identified yet; try next round
    data[link.payloadKey] = parent.uuid;
  }
  return data;
}

/* ------------------------------------------------------------------ push */

interface ChangeEntry {
  id: number;
  table_name: string;
  row_uuid: string;
  op: 'upsert' | 'delete';
  changed_at: string;
  scope: SyncScope;
}

async function pushChanges(deps: SyncDeps, report: SyncReport): Promise<void> {
  const { db, server, files, userId } = deps;
  const entries = await db.getAllAsync<ChangeEntry>('SELECT id, table_name, row_uuid, op, changed_at, scope FROM sync_changes ORDER BY id ASC LIMIT 5000');
  if (entries.length === 0) return;

  // Collapse to the latest entry per row and scope; remember every id so the log can be trimmed.
  const latest = new Map<string, ChangeEntry>();
  const idsByKey = new Map<string, number[]>();
  for (const e of entries) {
    const key = `${e.scope}|${e.table_name}:${e.row_uuid}`;
    latest.set(key, e);
    const ids = idsByKey.get(key) ?? [];
    ids.push(e.id);
    idsByKey.set(key, ids);
  }

  // Dependency order so parents reach the server (and other devices) first.
  const order = new Map(SYNC_TABLES.map((t, i) => [t.name, i]));
  const sorted = [...latest.values()].sort((a, b) => (order.get(a.table_name) ?? 99) - (order.get(b.table_name) ?? 99) || a.id - b.id);

  const rows: PushRow[] = [];
  const keysInBatch: string[] = [];
  const scopesInBatch: SyncScope[] = [];
  const skipKeys = new Set<string>(); // e.g. media not uploaded yet — keep in the log

  for (const e of sorted) {
    const cfg = SYNC_TABLE_BY_NAME[e.table_name];
    const key = `${e.scope}|${e.table_name}:${e.row_uuid}`;
    if (!cfg) {
      skipKeys.add(key);
      continue;
    }
    if (e.op === 'delete') {
      rows.push({ table_name: e.table_name, row_uuid: e.row_uuid, data: null, updated_at: e.changed_at, deleted: true });
      keysInBatch.push(key);
      scopesInBatch.push(e.scope);
      continue;
    }
    const row = await db.getFirstAsync<Record<string, unknown>>(`SELECT * FROM ${cfg.name} WHERE uuid = ?`, [e.row_uuid]);
    if (!row) {
      // Deleted after the change was logged (the delete entry follows, or the row never synced).
      rows.push({ table_name: e.table_name, row_uuid: e.row_uuid, data: null, updated_at: e.changed_at, deleted: true });
      keysInBatch.push(key);
      scopesInBatch.push(e.scope);
      continue;
    }
    // The row may have changed scope since the entry was logged (e.g. made joint, then private
    // again): the trigger logged a delete for the old scope, so only push it in its current scope.
    const currentScope: SyncScope = cfg.scopeExpr ? (row.joint_pair_id ? 'joint' : 'user') : 'user';
    if (currentScope !== e.scope) {
      skipKeys.add(key);
      // Drop the stale entry: the current scope has its own entry.
      for (const id of idsByKey.get(key) ?? []) await db.runAsync('DELETE FROM sync_changes WHERE id = ?', [id]);
      continue;
    }
    const data = await serializeRow(db, cfg, row);
    if (!data) {
      skipKeys.add(key);
      continue;
    }
    if (cfg.mediaColumn) {
      const localUri = String(row[cfg.mediaColumn] ?? '');
      const remotePath = remotePathFor(userId, cfg.name, e.row_uuid, localUri);
      const media = await db.getFirstAsync<{ uploaded: number; remote_path: string }>('SELECT uploaded, remote_path FROM sync_media WHERE row_table = ? AND row_uuid = ?', [cfg.name, e.row_uuid]);
      let uploaded = !!media?.uploaded;
      if (!uploaded) {
        if (!files.exists(localUri)) {
          // The file is gone (or never existed): push the row without it; the other side keeps what it has.
          data.remote_path = media?.remote_path ?? null;
        } else {
          try {
            await server.uploadMedia(remotePath, localUri);
            uploaded = true;
            report.mediaUploaded += 1;
            await db.runAsync(
              `INSERT INTO sync_media (row_table, row_uuid, local_uri, remote_path, uploaded, downloaded)
               VALUES (?, ?, ?, ?, 1, 1)
               ON CONFLICT(row_table, row_uuid) DO UPDATE SET uploaded = 1, downloaded = 1, remote_path = excluded.remote_path, local_uri = excluded.local_uri`,
              [cfg.name, e.row_uuid, localUri, remotePath],
            );
            // Videos are held on the phone only until they are in the cloud.
            if (row.type === 'video' && deps.hooks?.discardUploadedVideos?.() && files.remove) {
              try {
                files.remove(localUri);
              } catch {
                /* keep the copy */
              }
            }
          } catch (err) {
            report.errors.push(`upload ${cfg.name}/${e.row_uuid}: ${messageOf(err)}`);
            skipKeys.add(key);
            continue;
          }
        }
      }
      if (uploaded) data.remote_path = media?.remote_path ?? remotePath;
    }
    rows.push({ table_name: e.table_name, row_uuid: e.row_uuid, data, updated_at: e.changed_at, deleted: false });
    keysInBatch.push(key);
    scopesInBatch.push(e.scope);
  }

  for (const scope of SCOPES) {
    const scoped = rows.map((r, i) => ({ r, key: keysInBatch[i] })).filter((_, i) => scopesInBatch[i] === scope);
    for (let i = 0; i < scoped.length; i += PUSH_BATCH) {
      const batch = scoped.slice(i, i + PUSH_BATCH);
      const result = await server.push(batch.map((b) => b.r), scope);
      report.pushed += batch.length;
      const ids = batch.flatMap((b) => idsByKey.get(b.key) ?? []);
      for (let j = 0; j < ids.length; j += 500) {
        const chunk = ids.slice(j, j + 500);
        await db.runAsync(`DELETE FROM sync_changes WHERE id IN (${chunk.map(() => '?').join(',')})`, chunk);
      }
      if (result.rejected.length > 0) {
        report.rejected += result.rejected.length;
        await applyServerRows(deps, result.rejected, report, scope);
      }
    }
  }
}

/* ------------------------------------------------------------------ pull */

async function pullChanges(deps: SyncDeps, report: SyncReport): Promise<void> {
  const { db, server } = deps;
  for (const scope of SCOPES) {
    let cursor = (await getSyncState(db, cursorKey(scope))) || EPOCH;
    for (let page = 0; page < 200; page++) {
      const rows = await server.pull(cursor, PULL_PAGE, scope);
      if (rows.length === 0) break;
      report.pulled += rows.length;
      await applyServerRows(deps, rows, report, scope);
      cursor = rows.reduce((max, r) => (r.server_updated_at > max ? r.server_updated_at : max), cursor);
      await setSyncState(db, cursorKey(scope), cursor);
      if (rows.length < PULL_PAGE) break;
    }
  }
  await retryDeferred(deps, report);
}

/* ----------------------------------------------------------------- apply */

type ApplyOutcome = 'applied' | 'deleted' | 'deferred' | 'ignored';

async function applyServerRows(deps: SyncDeps, rows: ServerRow[], report: SyncReport, scope: SyncScope = 'user'): Promise<void> {
  const { db } = deps;
  const order = new Map(SYNC_TABLES.map((t, i) => [t.name, i]));
  const sorted = [...rows].sort((a, b) => {
    // upserts in dependency order, then deletes (children first so cascades stay quiet)
    const ad = a.deleted_at ? 1 : 0, bd = b.deleted_at ? 1 : 0;
    if (ad !== bd) return ad - bd;
    const oa = order.get(a.table_name) ?? 99, ob = order.get(b.table_name) ?? 99;
    return ad ? ob - oa : oa - ob;
  });

  const before = (await db.getFirstAsync<{ m: number | null }>('SELECT MAX(id) AS m FROM sync_changes'))?.m ?? 0;
  const touched: string[] = [];
  await db.withTransactionAsync(async () => {
    for (const row of sorted) {
      const outcome = await applyOne(deps, row, scope);
      if (outcome === 'applied') report.applied += 1;
      else if (outcome === 'deleted') report.deleted += 1;
      else if (outcome === 'deferred') report.deferred += 1;
      if (outcome === 'applied' || outcome === 'deleted') touched.push(`${row.table_name}:${row.row_uuid}`);
    }
    // Remove the echoes our own writes just produced in the change log.
    for (let i = 0; i < touched.length; i += 300) {
      const chunk = touched.slice(i, i + 300);
      await db.runAsync(
        `DELETE FROM sync_changes WHERE id > ? AND (table_name || ':' || row_uuid) IN (${chunk.map(() => '?').join(',')})`,
        [before, ...chunk],
      );
    }
  });
}

async function applyOne(deps: SyncDeps, row: ServerRow, scope: SyncScope): Promise<ApplyOutcome> {
  const { db } = deps;
  const cfg = SYNC_TABLE_BY_NAME[row.table_name];
  if (!cfg) return 'ignored';

  if (row.deleted_at || !row.data) {
    if (cfg.singleton || cfg.name === 'app_settings') return 'ignored';
    if (cfg.scopeExpr) {
      // A tombstone only applies to a row that still lives in that scope: a task made
      // private again leaves a joint tombstone behind that must not delete the private copy.
      const local = await db.getFirstAsync<{ joint_pair_id: string | null }>(`SELECT joint_pair_id FROM ${cfg.name} WHERE uuid = ?`, [row.row_uuid]);
      if (local && (local.joint_pair_id ? 'joint' : 'user') !== scope) return 'ignored';
    }
    await db.runAsync(`DELETE FROM sync_deferred WHERE table_name = ? AND row_uuid = ?`, [cfg.name, row.row_uuid]);
    const res = await db.runAsync(`DELETE FROM ${cfg.name} WHERE uuid = ?`, [row.row_uuid]);
    if (cfg.mediaColumn) await db.runAsync('DELETE FROM sync_media WHERE row_table = ? AND row_uuid = ?', [cfg.name, row.row_uuid]);
    return res.changes > 0 ? 'deleted' : 'ignored';
  }

  const data = row.data;
  // Resolve parents back to local ids.
  const parentValues: Record<string, number | null> = {};
  for (const link of cfg.parents ?? []) {
    const parentUuid = data[link.payloadKey];
    if (parentUuid === null || parentUuid === undefined) {
      if (link.nullable) {
        parentValues[link.column] = null;
        continue;
      }
      return 'ignored';
    }
    const parent = await db.getFirstAsync<{ id: number }>(`SELECT id FROM ${link.table} WHERE uuid = ?`, [String(parentUuid)]);
    if (!parent) {
      await db.runAsync(
        `INSERT INTO sync_deferred (table_name, row_uuid, payload, updated_at, attempts) VALUES (?, ?, ?, ?, 0)
         ON CONFLICT(table_name, row_uuid) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
        [cfg.name, row.row_uuid, JSON.stringify(data), row.updated_at],
      );
      return 'deferred';
    }
    parentValues[link.column] = parent.id;
  }

  if (cfg.singleton) {
    const sets = cfg.columns.map((c) => `${c} = ?`).join(', ');
    await db.runAsync(`UPDATE ${cfg.name} SET ${sets}, uuid = ? WHERE ${cfg.singleton}`, [...cfg.columns.map((c) => toSql(data[c])), row.row_uuid]);
    return 'applied';
  }
  if (cfg.name === 'app_settings') {
    const key = String(data.key ?? row.row_uuid.replace(/^setting:/, ''));
    await db.runAsync(
      'INSERT INTO app_settings (key, value, uuid) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, uuid = excluded.uuid',
      [key, String(data.value ?? ''), row.row_uuid],
    );
    return 'applied';
  }

  // Only the columns the payload carries: rows written by an older app version
  // leave newer columns at their defaults instead of nulling them.
  const present = cfg.columns.filter((c) => Object.prototype.hasOwnProperty.call(data, c));
  const cols = [...present, ...Object.keys(parentValues)];
  const values = [...present.map((c) => toSql(data[c])), ...Object.values(parentValues)];
  const updates = cols.map((c) => `${c} = excluded.${c}`).join(', ');
  await db.runAsync(
    `INSERT INTO ${cfg.name} (uuid, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})
     ON CONFLICT(uuid) DO UPDATE SET ${updates}`,
    [row.row_uuid, ...values],
  );
  await db.runAsync('DELETE FROM sync_deferred WHERE table_name = ? AND row_uuid = ?', [cfg.name, row.row_uuid]);

  if (cfg.mediaColumn && typeof data.remote_path === 'string' && data.remote_path) {
    // remote_path null means the origin phone never had the file to upload: nothing to fetch.
    const localUri = String(data[cfg.mediaColumn] ?? '');
    const remotePath = data.remote_path;
    // Photos and voice clips are fetched for offline use; videos stream from the cloud on demand.
    const have = deps.files.exists(localUri) || data.type === 'video' ? 1 : 0;
    await db.runAsync(
      `INSERT INTO sync_media (row_table, row_uuid, local_uri, remote_path, uploaded, downloaded)
       VALUES (?, ?, ?, ?, 1, ?)
       ON CONFLICT(row_table, row_uuid) DO UPDATE SET local_uri = excluded.local_uri, remote_path = excluded.remote_path, downloaded = MAX(sync_media.downloaded, excluded.downloaded)`,
      [cfg.name, row.row_uuid, localUri, remotePath, have],
    );
  }

  if (cfg.name === 'tasks' && deps.hooks?.scheduleReminder) {
    const task = await db.getFirstAsync<{ id: number; title: string; reminder_at: string | null; is_completed: number; notification_id: string | null }>(
      'SELECT id, title, reminder_at, is_completed, notification_id FROM tasks WHERE uuid = ?',
      [row.row_uuid],
    );
    if (task && task.reminder_at && !task.is_completed && !task.notification_id && new Date(task.reminder_at).getTime() > Date.now()) {
      try {
        const id = await deps.hooks.scheduleReminder({ id: task.id, title: task.title, reminder_at: task.reminder_at });
        if (id) await db.runAsync('UPDATE tasks SET notification_id = ? WHERE id = ?', [id, task.id]);
      } catch {
        /* reminders are best effort */
      }
    }
  }
  return 'applied';
}

async function retryDeferred(deps: SyncDeps, report: SyncReport): Promise<void> {
  const { db } = deps;
  const rows = await db.getAllAsync<{ table_name: string; row_uuid: string; payload: string; updated_at: string; attempts: number }>(
    'SELECT table_name, row_uuid, payload, updated_at, attempts FROM sync_deferred WHERE attempts < 50 ORDER BY rowid ASC LIMIT 500',
  );
  if (rows.length === 0) return;
  await db.runAsync('UPDATE sync_deferred SET attempts = attempts + 1');
  const asServerRows: ServerRow[] = rows.map((r) => ({
    table_name: r.table_name,
    row_uuid: r.row_uuid,
    data: JSON.parse(r.payload) as Record<string, unknown>,
    updated_at: r.updated_at,
    deleted_at: null,
    server_updated_at: r.updated_at,
  }));
  await applyServerRows(deps, asServerRows, report);
}

/* ----------------------------------------------------------------- media */

async function syncMediaFiles(deps: SyncDeps, report: SyncReport): Promise<void> {
  const { db, server, files } = deps;
  const pending = await db.getAllAsync<{ row_table: string; row_uuid: string; local_uri: string; remote_path: string }>(
    'SELECT row_table, row_uuid, local_uri, remote_path FROM sync_media WHERE downloaded = 0 AND attempts < 20 ORDER BY rowid ASC LIMIT 50',
  );
  for (const m of pending) {
    if (files.exists(m.local_uri)) {
      await db.runAsync('UPDATE sync_media SET downloaded = 1 WHERE row_table = ? AND row_uuid = ?', [m.row_table, m.row_uuid]);
      continue;
    }
    try {
      await server.downloadMedia(m.remote_path, m.local_uri);
      report.mediaDownloaded += 1;
      await db.runAsync('UPDATE sync_media SET downloaded = 1 WHERE row_table = ? AND row_uuid = ?', [m.row_table, m.row_uuid]);
    } catch (err) {
      report.errors.push(`download ${m.remote_path}: ${messageOf(err)}`);
      await db.runAsync('UPDATE sync_media SET attempts = attempts + 1 WHERE row_table = ? AND row_uuid = ?', [m.row_table, m.row_uuid]);
    }
  }
}

/* ------------------------------------------------------------------- run */

let running: Promise<SyncReport> | null = null;
let rerun = false;

/** Runs one full round; concurrent calls join the running round and queue one more. */
export function runSync(deps: SyncDeps): Promise<SyncReport> {
  if (running) {
    rerun = true;
    return running;
  }
  running = (async () => {
    let report = await syncOnce(deps);
    while (rerun) {
      rerun = false;
      const again = await syncOnce(deps);
      report = mergeReports(report, again);
    }
    return report;
  })().finally(() => {
    running = null;
  });
  return running;
}

export async function syncOnce(deps: SyncDeps): Promise<SyncReport> {
  const report: SyncReport = { pushed: 0, rejected: 0, pulled: 0, applied: 0, deleted: 0, deferred: 0, mediaUploaded: 0, mediaDownloaded: 0, errors: [] };
  const now = deps.now ?? isoNow;
  try {
    await pushChanges(deps, report);
    await pullChanges(deps, report);
    await syncMediaFiles(deps, report);
    await setSyncState(deps.db, 'last_sync_at', now());
    await setSyncState(deps.db, 'last_error', report.errors[0] ?? '');
  } catch (err) {
    report.errors.push(messageOf(err));
    await setSyncState(deps.db, 'last_error', messageOf(err)).catch(() => undefined);
    throw Object.assign(err instanceof Error ? err : new Error(messageOf(err)), { report });
  }
  return report;
}

function mergeReports(a: SyncReport, b: SyncReport): SyncReport {
  return {
    pushed: a.pushed + b.pushed,
    rejected: a.rejected + b.rejected,
    pulled: a.pulled + b.pulled,
    applied: a.applied + b.applied,
    deleted: a.deleted + b.deleted,
    deferred: b.deferred,
    mediaUploaded: a.mediaUploaded + b.mediaUploaded,
    mediaDownloaded: a.mediaDownloaded + b.mediaDownloaded,
    errors: [...a.errors, ...b.errors],
  };
}

/** Wipes everything the account owns on this phone (sign-out "erase" / delete account). */
export async function eraseLocalData(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    await setSyncState(db, 'applying', '1');
    try {
      for (const t of [...SYNC_TABLES].reverse()) {
        if (t.singleton) await db.runAsync(`UPDATE ${t.name} SET display_name = '', fingerprint_enabled = 0, onboarding_completed = 0 WHERE ${t.singleton}`);
        else if (t.name === 'app_settings') continue;
        else await db.runAsync(`DELETE FROM ${t.name}`);
      }
      await db.runAsync('DELETE FROM sync_changes');
      await db.runAsync('DELETE FROM sync_deferred');
      await db.runAsync('DELETE FROM sync_media');
      await db.runAsync(`UPDATE sync_state SET value = '' WHERE key IN ('user_id', 'pull_cursor', 'pull_cursor_joint', 'last_sync_at', 'last_error')`);
    } finally {
      await setSyncState(db, 'applying', '0');
    }
  });
}

/**
 * Re-queues every row for a full push (used after binding a phone to an
 * account). Rows carry their own timestamps so the cloud's newer versions win;
 * seed rows (profile, settings) go out with an epoch timestamp, so they never
 * overwrite what the account already has.
 */
export async function queueFullPush(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const t of SYNC_TABLES) {
      const scope = t.scopeExpr ? t.scopeExpr('NEW').replace(/NEW\./g, '') : "'user'";
      await db.runAsync(
        `INSERT INTO sync_changes (table_name, row_uuid, op, changed_at, scope)
           SELECT ?, uuid, 'upsert', ${backfillTimestampExpr(t.name)}, ${scope} FROM ${t.name} WHERE uuid IS NOT NULL`,
        [t.name],
      );
    }
  });
}

/** SQL for the version timestamp of an existing row when it is (re)queued wholesale. */
export function backfillTimestampExpr(table: string): string {
  if (table === 'user_profile' || table === 'app_settings') return "'1970-01-01T00:00:00.000Z'";
  if (table === 'tasks' || table === 'notes' || table === 'journal_entries') return "COALESCE(updated_at, created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
  if (table === 'daily_quote_history') return "COALESCE(displayed_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
  if (table === 'daily_budgets') return "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
  if (table === 'task_time_logs') return "COALESCE(ended_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
  return "COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
}

function toSql(v: unknown): string | number | null {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' || typeof v === 'string') return v;
  return JSON.stringify(v);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
