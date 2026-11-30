import type { SQLiteDatabase } from 'expo-sqlite';

import { nowIso } from '@/db/client';
import type { UserProfile } from '@/types';

export async function getProfile(db: SQLiteDatabase): Promise<UserProfile> {
  const row = await db.getFirstAsync<UserProfile>('SELECT * FROM user_profile WHERE id = 1');
  if (row) return row;
  const created_at = nowIso();
  await db.runAsync(
    'INSERT OR IGNORE INTO user_profile (id, display_name, fingerprint_enabled, onboarding_completed, created_at) VALUES (1, ?, 0, 0, ?)',
    ['', created_at],
  );
  return { id: 1, display_name: '', fingerprint_enabled: 0, onboarding_completed: 0, created_at };
}

export async function setDisplayName(db: SQLiteDatabase, name: string): Promise<void> {
  await db.runAsync('UPDATE user_profile SET display_name = ? WHERE id = 1', [name.trim()]);
}

export async function setFingerprintEnabled(db: SQLiteDatabase, enabled: boolean): Promise<void> {
  await db.runAsync('UPDATE user_profile SET fingerprint_enabled = ? WHERE id = 1', [enabled ? 1 : 0]);
}

export async function completeOnboarding(db: SQLiteDatabase, name: string): Promise<void> {
  await db.runAsync(
    'UPDATE user_profile SET display_name = ?, fingerprint_enabled = 1, onboarding_completed = 1 WHERE id = 1',
    [name.trim()],
  );
}
