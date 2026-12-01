import { partnerUpgradeStatements, syncSchemaStatements } from '@/sync/tables';

/**
 * SQLite schema and migrations for Excerpts.
 *
 * Every migration is a list of SQL statements executed inside one
 * transaction. `PRAGMA user_version` tracks the applied version so new app
 * versions can append migrations without ever touching user data.
 */

export interface Migration {
  version: number;
  statements: string[];
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS user_profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        display_name TEXT NOT NULL DEFAULT '',
        fingerprint_enabled INTEGER NOT NULL DEFAULT 0,
        onboarding_completed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS daily_quote_history (
        date TEXT PRIMARY KEY,
        quote_id INTEGER NOT NULL,
        displayed_at TEXT NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        title TEXT NOT NULL,
        notes TEXT,
        is_completed INTEGER NOT NULL DEFAULT 0,
        completed_at TEXT,
        reminder_at TEXT,
        notification_id TEXT,
        allocated_seconds INTEGER NOT NULL DEFAULT 0,
        time_spent_seconds INTEGER NOT NULL DEFAULT 0,
        overtime_seconds INTEGER NOT NULL DEFAULT 0,
        active_timer_mode TEXT CHECK (active_timer_mode IN ('countdown', 'stopwatch')),
        active_timer_started_at INTEGER,
        timer_notification_id TEXT,
        is_overtime INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_tasks_date ON tasks(date);`,
      `CREATE INDEX IF NOT EXISTS idx_tasks_active ON tasks(active_timer_started_at) WHERE active_timer_started_at IS NOT NULL;`,

      `CREATE TABLE IF NOT EXISTS task_time_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        mode TEXT NOT NULL CHECK (mode IN ('countdown', 'stopwatch')),
        allocated_seconds INTEGER NOT NULL DEFAULT 0,
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        overtime_seconds INTEGER NOT NULL DEFAULT 0,
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_task_time_logs_task ON task_time_logs(task_id);`,

      `CREATE TABLE IF NOT EXISTS folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#5436E8',
        created_at TEXT NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
        title TEXT NOT NULL DEFAULT '',
        content_json TEXT NOT NULL DEFAULT '[]',
        plain_text_preview TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);`,
      `CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at DESC);`,

      `CREATE TABLE IF NOT EXISTS note_attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('audio', 'image')),
        local_uri TEXT NOT NULL,
        duration_seconds REAL,
        created_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_note_attachments_note ON note_attachments(note_id);`,

      `CREATE TABLE IF NOT EXISTS journal_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL UNIQUE,
        text_content TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_journal_entries_date ON journal_entries(date);`,

      `CREATE TABLE IF NOT EXISTS journal_media (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN ('audio', 'image')),
        local_uri TEXT NOT NULL,
        duration_seconds REAL,
        created_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_journal_media_entry ON journal_media(journal_entry_id);`,

      `CREATE TABLE IF NOT EXISTS daily_budgets (
        date TEXT PRIMARY KEY,
        budget_amount REAL NOT NULL DEFAULT 0,
        currency_code TEXT NOT NULL DEFAULT 'USD'
      );`,

      `CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        amount REAL NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'Other',
        created_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);`,

      `CREATE TABLE IF NOT EXISTS daily_gratitude (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL UNIQUE,
        item_1 TEXT NOT NULL DEFAULT '',
        item_2 TEXT NOT NULL DEFAULT '',
        item_3 TEXT NOT NULL DEFAULT '',
        was_successful_day INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_daily_gratitude_date ON daily_gratitude(date);`,

      `CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );`,

      `INSERT OR IGNORE INTO user_profile (id, display_name, fingerprint_enabled, onboarding_completed, created_at)
        VALUES (1, '', 0, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));`,

      `INSERT OR IGNORE INTO app_settings (key, value) VALUES
        ('currency_code', 'USD'),
        ('default_daily_budget', '0'),
        ('success_threshold', '70'),
        ('success_requires_budget', '1'),
        ('end_of_day_time', '21:00'),
        ('end_of_day_notification_id', ''),
        ('theme', 'system'),
        ('quote_shuffle_queue_json', '[]'),
        ('quote_queue_index', '0'),
        ('eod_prompted_date', ''),
        ('haptics_enabled', '1'),
        ('timer_sound_enabled', '1');`,
    ],
  },
  {
    version: 2,
    statements: [
      // Checklists live in the notes table, distinguished by `kind`.
      `ALTER TABLE notes ADD COLUMN kind TEXT NOT NULL DEFAULT 'note';`,
      `CREATE INDEX IF NOT EXISTS idx_notes_kind ON notes(kind);`,
      // Screenshot / app-switcher blocking became a user choice.
      `INSERT OR IGNORE INTO app_settings (key, value) VALUES ('block_screenshots', '1');`,
    ],
  },
  {
    version: 3,
    statements: [
      // The journal moves from one row per day to any number of timestamped
      // entries per day: rebuild the table without the UNIQUE(date) constraint.
      // (initializeDatabase runs migrations with foreign keys OFF so the DROP
      // does not cascade into journal_media.)
      `CREATE TABLE journal_entries_v3 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        text_content TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );`,
      `INSERT INTO journal_entries_v3 (id, date, text_content, created_at, updated_at)
        SELECT id, date, text_content, created_at, updated_at FROM journal_entries;`,
      `DROP TABLE journal_entries;`,
      `ALTER TABLE journal_entries_v3 RENAME TO journal_entries;`,
      `CREATE INDEX IF NOT EXISTS idx_journal_entries_date ON journal_entries(date);`,
      `CREATE INDEX IF NOT EXISTS idx_journal_entries_day_time ON journal_entries(date, created_at);`,
      // Cloud backup (via the phone's mail app) and the paid plan.
      `INSERT OR IGNORE INTO app_settings (key, value) VALUES
        ('backup_email', ''),
        ('premium_until', ''),
        ('premium_code', ''),
        ('last_backup_at', ''),
        ('upsell_shown_date', '');`,
    ],
  },
  {
    version: 4,
    statements: [
      // Morning "plan your day" reminder and the month-end Gratitude Fortress.
      `INSERT OR IGNORE INTO app_settings (key, value) VALUES
        ('morning_enabled', '1'),
        ('morning_time', '07:30'),
        ('morning_notification_id', ''),
        ('fortress_enabled', '1'),
        ('fortress_notification_id', ''),
        ('fortress_notification_month', ''),
        ('fortress_seen_month', '');`,
    ],
  },
  {
    version: 5,
    statements: [
      // Cloud edition: account + sync bookkeeping, and the sync machinery
      // (uuid identities, change log, triggers) for every synced table.
      `INSERT OR IGNORE INTO app_settings (key, value) VALUES
        ('lock_enabled', '1'),
        ('sync_enabled', '1'),
        ('sync_on_cellular', '1'),
        ('account_email', ''),
        ('account_provider', ''),
        ('premium_checked_at', '');`,
      ...syncSchemaStatements(),
    ],
  },
  {
    version: 6,
    statements: [
      // Accountability partners (shared / joint tasks) and video in the journal.
      ...partnerUpgradeStatements(),
    ],
  },
  {
    version: 7,
    statements: [
      // Planned start time of a task ('HH:MM' on its date): with the allocation it
      // gives the planned slot, shown against the actual start / finish times.
      `ALTER TABLE tasks ADD COLUMN planned_start TEXT`,
      // Lock methods on this device: biometrics live in user_profile.fingerprint_enabled,
      // the password hash in the secure store; this flag mirrors "a password is set".
      `INSERT OR IGNORE INTO app_settings (key, value) VALUES
        ('lock_password_set', '0'),
        ('plan_prompt_done', '0');`,
    ],
  },
];

export const CURRENT_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
