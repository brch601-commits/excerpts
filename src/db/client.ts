import type { SQLiteDatabase } from 'expo-sqlite';

import { CURRENT_SCHEMA_VERSION, MIGRATIONS } from './schema';

export const DATABASE_NAME = 'excerpts.db';

/**
 * Runs once per process, before any screen renders (see SQLiteProvider in
 * app/_layout.tsx). Applies pending migrations inside a transaction and
 * enables the per-connection pragmas every query relies on.
 */
export async function initializeDatabase(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');
  await db.execAsync('PRAGMA busy_timeout = 3000;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  if (version >= CURRENT_SCHEMA_VERSION) {
    return;
  }

  for (const migration of MIGRATIONS) {
    if (migration.version <= version) continue;
    await db.withTransactionAsync(async () => {
      for (const statement of migration.statements) {
        await db.execAsync(statement);
      }
      await db.execAsync(`PRAGMA user_version = ${migration.version}`);
    });
    version = migration.version;
  }
}

/** ISO-8601 UTC timestamp used for every *_at column. */
export function nowIso(): string {
  return new Date().toISOString();
}
