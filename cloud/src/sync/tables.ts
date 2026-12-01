/**
 * What syncs, and how each local table maps onto the cloud.
 *
 * Every synced table carries a `uuid` column — the identity a row keeps across
 * devices. Integer ids stay local (and keep the foreign keys fast); when a row
 * is pushed, each parent foreign key is translated into the parent's uuid and
 * translated back on the receiving device.
 *
 * Device-only columns (notification ids, timer-notification ids) never leave
 * the phone: each device schedules its own notifications.
 */

export interface ParentLink {
  /** Local integer foreign-key column, e.g. `task_id`. */
  column: string;
  /** Parent table. */
  table: string;
  /** Key used in the sync payload, e.g. `task_uuid`. */
  payloadKey: string;
  nullable?: boolean;
}

export interface SyncTable {
  name: string;
  /** SQL expression (in trigger scope, NEW.* available) that yields the uuid for a new row. */
  uuidExpr: string;
  /** Columns copied into the payload (besides parents). */
  columns: string[];
  parents?: ParentLink[];
  /** Column holding an app-private media file path (uploaded/downloaded alongside the row). */
  mediaColumn?: string;
  /** Only rows matching this SQL condition (NEW./OLD. prefixed by the generator) sync. */
  rowFilter?: (alias: 'NEW' | 'OLD') => string;
  /** For single-row tables: the WHERE clause that locates the row on upsert. */
  singleton?: string;
  /**
   * SQL (trigger scope, alias NEW/OLD) that yields the sync scope of a row:
   * 'user' (the account's own data) or 'joint' (shared with a partner, lives
   * in the pair's rows on the server). Defaults to 'user'.
   */
  scopeExpr?: (alias: 'NEW' | 'OLD') => string;
}

export type SyncScope = 'user' | 'joint';

const RANDOM_UUID = "lower(hex(randomblob(16)))";

/** Settings that are the user's preferences (synced), as opposed to per-device bookkeeping. */
export const SYNCED_SETTING_KEYS = [
  'currency_code',
  'default_daily_budget',
  'success_threshold',
  'success_requires_budget',
  'end_of_day_time',
  'theme',
  'haptics_enabled',
  'timer_sound_enabled',
  'block_screenshots',
  'morning_enabled',
  'morning_time',
  'fortress_enabled',
  'backup_email',
] as const;

const settingKeyList = SYNCED_SETTING_KEYS.map((k) => `'${k}'`).join(', ');

/** In dependency order: parents before children. */
export const SYNC_TABLES: SyncTable[] = [
  {
    name: 'user_profile',
    uuidExpr: "'profile'",
    columns: ['display_name'],
    singleton: 'id = 1',
  },
  {
    name: 'app_settings',
    uuidExpr: "'setting:' || NEW.key",
    columns: ['key', 'value'],
    rowFilter: (a) => `${a}.key IN (${settingKeyList})`,
  },
  {
    name: 'daily_quote_history',
    uuidExpr: 'NEW.date',
    columns: ['date', 'quote_id', 'displayed_at'],
  },
  {
    name: 'folders',
    uuidExpr: RANDOM_UUID,
    columns: ['name', 'color', 'created_at'],
  },
  {
    name: 'tasks',
    uuidExpr: RANDOM_UUID,
    columns: [
      'date',
      'title',
      'notes',
      'is_completed',
      'completed_at',
      'reminder_at',
      'allocated_seconds',
      'time_spent_seconds',
      'overtime_seconds',
      'active_timer_mode',
      'active_timer_started_at',
      'is_overtime',
      'sort_order',
      'created_at',
      'updated_at',
      'shared_with_partner',
      'joint_pair_id',
      'completed_by',
      'planned_start',
    ],
    scopeExpr: (a) => `CASE WHEN ${a}.joint_pair_id IS NULL OR ${a}.joint_pair_id = '' THEN 'user' ELSE 'joint' END`,
  },
  {
    name: 'task_time_logs',
    uuidExpr: RANDOM_UUID,
    columns: ['mode', 'allocated_seconds', 'duration_seconds', 'overtime_seconds', 'started_at', 'ended_at'],
    parents: [{ column: 'task_id', table: 'tasks', payloadKey: 'task_uuid' }],
  },
  {
    name: 'notes',
    uuidExpr: RANDOM_UUID,
    columns: ['title', 'content_json', 'plain_text_preview', 'kind', 'created_at', 'updated_at'],
    parents: [{ column: 'folder_id', table: 'folders', payloadKey: 'folder_uuid', nullable: true }],
  },
  {
    name: 'note_attachments',
    uuidExpr: RANDOM_UUID,
    columns: ['type', 'local_uri', 'duration_seconds', 'created_at'],
    parents: [{ column: 'note_id', table: 'notes', payloadKey: 'note_uuid' }],
    mediaColumn: 'local_uri',
  },
  {
    name: 'journal_entries',
    uuidExpr: RANDOM_UUID,
    columns: ['date', 'text_content', 'created_at', 'updated_at'],
  },
  {
    name: 'journal_media',
    uuidExpr: RANDOM_UUID,
    columns: ['type', 'local_uri', 'duration_seconds', 'created_at'],
    parents: [{ column: 'journal_entry_id', table: 'journal_entries', payloadKey: 'entry_uuid' }],
    mediaColumn: 'local_uri',
  },
  {
    name: 'daily_budgets',
    uuidExpr: 'NEW.date',
    columns: ['date', 'budget_amount', 'currency_code'],
  },
  {
    name: 'expenses',
    uuidExpr: RANDOM_UUID,
    columns: ['date', 'amount', 'description', 'category', 'created_at'],
  },
  {
    name: 'daily_gratitude',
    uuidExpr: 'NEW.date',
    columns: ['date', 'item_1', 'item_2', 'item_3', 'was_successful_day', 'created_at'],
  },
];

export const SYNC_TABLE_BY_NAME: Record<string, SyncTable> = Object.fromEntries(SYNC_TABLES.map((t) => [t.name, t]));

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const NOT_APPLYING = "(SELECT value FROM sync_state WHERE key = 'applying') = '0'";

/**
 * SQL that adds the sync machinery to a database that already has the app's
 * tables: uuid columns, the change log, the state table, and the triggers
 * that keep the log up to date no matter which code path writes a row.
 */
export function syncSchemaStatements(): string[] {
  const out: string[] = [
    `CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
    `INSERT OR IGNORE INTO sync_state (key, value) VALUES
      ('applying', '0'), ('user_id', ''), ('device_id', ${RANDOM_UUID}), ('pull_cursor', ''),
      ('last_sync_at', ''), ('last_error', ''), ('schema_pushed', '0');`,
    `CREATE TABLE IF NOT EXISTS sync_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT NOT NULL,
      row_uuid TEXT NOT NULL,
      op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
      changed_at TEXT NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_sync_changes_row ON sync_changes(table_name, row_uuid);`,
    `CREATE TABLE IF NOT EXISTS sync_deferred (
      table_name TEXT NOT NULL,
      row_uuid TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (table_name, row_uuid)
    );`,
    `CREATE TABLE IF NOT EXISTS sync_media (
      row_table TEXT NOT NULL,
      row_uuid TEXT NOT NULL,
      local_uri TEXT NOT NULL,
      remote_path TEXT NOT NULL,
      uploaded INTEGER NOT NULL DEFAULT 0,
      downloaded INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (row_table, row_uuid)
    );`,
  ];
  for (const t of SYNC_TABLES) {
    out.push(`ALTER TABLE ${t.name} ADD COLUMN uuid TEXT;`);
    out.push(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${t.name}_uuid ON ${t.name}(uuid);`);
    out.push(...syncTriggerStatements(t, { withScope: false }));
  }
  // Backfill: give every existing row an identity and queue it for the first
  // push. Seed rows (profile, settings) carry an epoch timestamp so a fresh
  // install never overwrites what the account already holds; real entries
  // carry their own timestamps.
  for (const t of SYNC_TABLES) {
    const expr = t.uuidExpr.replace(/NEW\./g, '');
    const filter = t.rowFilter ? ` AND ${t.rowFilter('NEW').replace(/NEW\./g, '')}` : '';
    out.push(`UPDATE ${t.name} SET uuid = ${expr} WHERE uuid IS NULL${filter};`);
    out.push(
      `INSERT INTO sync_changes (table_name, row_uuid, op, changed_at)
         SELECT '${t.name}', uuid, 'upsert', ${backfillTimestamp(t.name)} FROM ${t.name} WHERE uuid IS NOT NULL;`,
    );
  }
  return out;
}

function backfillTimestamp(table: string): string {
  if (table === 'user_profile' || table === 'app_settings') return "'1970-01-01T00:00:00.000Z'";
  if (table === 'tasks' || table === 'notes' || table === 'journal_entries') return `COALESCE(updated_at, created_at, ${NOW})`;
  if (table === 'daily_quote_history') return `COALESCE(displayed_at, ${NOW})`;
  if (table === 'daily_budgets') return NOW;
  if (table === 'task_time_logs') return `COALESCE(ended_at, ${NOW})`;
  return `COALESCE(created_at, ${NOW})`;
}

export function syncTriggerStatements(t: SyncTable, opts: { withScope: boolean } = { withScope: true }): string[] {
  const newFilter = t.rowFilter ? ` AND ${t.rowFilter('NEW')}` : '';
  const oldFilter = t.rowFilter ? ` AND ${t.rowFilter('OLD')}` : '';
  const cols = opts.withScope ? '(table_name, row_uuid, op, changed_at, scope)' : '(table_name, row_uuid, op, changed_at)';
  const scopeNew = opts.withScope ? `, ${t.scopeExpr ? t.scopeExpr('NEW') : "'user'"}` : '';
  const scopeOld = opts.withScope ? `, ${t.scopeExpr ? t.scopeExpr('OLD') : "'user'"}` : '';
  return [
    `CREATE TRIGGER IF NOT EXISTS trg_sync_${t.name}_ai AFTER INSERT ON ${t.name}
      WHEN ${NOT_APPLYING}${newFilter}
      BEGIN
        UPDATE ${t.name} SET uuid = ${t.uuidExpr} WHERE rowid = NEW.rowid AND uuid IS NULL;
        INSERT INTO sync_changes ${cols}
          VALUES ('${t.name}', (SELECT uuid FROM ${t.name} WHERE rowid = NEW.rowid), 'upsert', ${NOW}${scopeNew});
      END;`,
    `CREATE TRIGGER IF NOT EXISTS trg_sync_${t.name}_au AFTER UPDATE ON ${t.name}
      WHEN ${NOT_APPLYING} AND NEW.uuid IS NOT NULL${newFilter}
      BEGIN
        INSERT INTO sync_changes ${cols}
          VALUES ('${t.name}', NEW.uuid, 'upsert', ${NOW}${scopeNew});
      END;`,
    `CREATE TRIGGER IF NOT EXISTS trg_sync_${t.name}_ad AFTER DELETE ON ${t.name}
      WHEN ${NOT_APPLYING} AND OLD.uuid IS NOT NULL${oldFilter}
      BEGIN
        INSERT INTO sync_changes ${cols}
          VALUES ('${t.name}', OLD.uuid, 'delete', ${NOW}${scopeOld});
      END;`,
    // Leaving a scope (e.g. a joint task made private again) deletes the row from the old scope.
    ...(opts.withScope && t.scopeExpr
      ? [
          `CREATE TRIGGER IF NOT EXISTS trg_sync_${t.name}_as AFTER UPDATE ON ${t.name}
            WHEN ${NOT_APPLYING} AND OLD.uuid IS NOT NULL AND (${t.scopeExpr('OLD')}) <> (${t.scopeExpr('NEW')})
            BEGIN
              INSERT INTO sync_changes ${cols}
                VALUES ('${t.name}', OLD.uuid, 'delete', ${NOW}${scopeOld});
            END;`,
        ]
      : []),
  ];
}

export function dropTriggerStatements(table: string): string[] {
  return ['ai', 'au', 'ad', 'as'].map((k) => `DROP TRIGGER IF EXISTS trg_sync_${table}_${k};`);
}

/**
 * Migration v6 on top of a v5 database: partner columns on tasks, video as
 * a journal media type, and the scope column on the change log.
 */
export function partnerUpgradeStatements(): string[] {
  const journalMedia = SYNC_TABLE_BY_NAME.journal_media;
  return [
    `ALTER TABLE sync_changes ADD COLUMN scope TEXT NOT NULL DEFAULT 'user';`,
    `INSERT OR IGNORE INTO sync_state (key, value) VALUES ('pull_cursor_joint', '');`,
    `ALTER TABLE tasks ADD COLUMN shared_with_partner INTEGER NOT NULL DEFAULT 0;`,
    `ALTER TABLE tasks ADD COLUMN joint_pair_id TEXT;`,
    `ALTER TABLE tasks ADD COLUMN completed_by TEXT;`,
    `CREATE INDEX IF NOT EXISTS idx_tasks_joint ON tasks(joint_pair_id);`,
    // Every trigger now records the scope of the change.
    ...SYNC_TABLES.filter((t) => t.name !== 'journal_media').flatMap((t) => [...dropTriggerStatements(t.name), ...syncTriggerStatements(t)]),
    // journal_media: allow type 'video' (SQLite cannot alter a CHECK; rebuild the table).
    ...dropTriggerStatements('journal_media'),
    `CREATE TABLE journal_media_v6 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN ('audio', 'image', 'video')),
      local_uri TEXT NOT NULL,
      duration_seconds REAL,
      created_at TEXT NOT NULL,
      uuid TEXT
    );`,
    `INSERT INTO journal_media_v6 (id, journal_entry_id, type, local_uri, duration_seconds, created_at, uuid)
      SELECT id, journal_entry_id, type, local_uri, duration_seconds, created_at, uuid FROM journal_media;`,
    `DROP TABLE journal_media;`,
    `ALTER TABLE journal_media_v6 RENAME TO journal_media;`,
    `CREATE INDEX IF NOT EXISTS idx_journal_media_entry ON journal_media(journal_entry_id);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_media_uuid ON journal_media(uuid);`,
    ...syncTriggerStatements(journalMedia),
    `INSERT OR IGNORE INTO app_settings (key, value) VALUES ('keep_videos_local', '0'), ('partner_nudges', '1');`,
  ];
}
