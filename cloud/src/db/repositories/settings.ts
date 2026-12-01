import type { SQLiteDatabase } from 'expo-sqlite';

import type { AppSettings } from '@/types';

export const DEFAULT_SETTINGS: AppSettings = {
  currency_code: 'USD',
  default_daily_budget: 0,
  success_threshold: 70,
  success_requires_budget: true,
  end_of_day_time: '21:00',
  end_of_day_notification_id: '',
  theme: 'system',
  quote_shuffle_queue_json: '[]',
  quote_queue_index: 0,
  eod_prompted_date: '',
  haptics_enabled: true,
  timer_sound_enabled: true,
  block_screenshots: true,
  backup_email: '',
  premium_until: '',
  premium_code: '',
  last_backup_at: '',
  upsell_shown_date: '',
  morning_enabled: true,
  morning_time: '07:30',
  morning_notification_id: '',
  fortress_enabled: true,
  fortress_notification_id: '',
  fortress_notification_month: '',
  fortress_seen_month: '',
  lock_enabled: true,
  sync_enabled: true,
  sync_on_cellular: true,
  account_email: '',
  account_provider: '',
  premium_checked_at: '',
  keep_videos_local: false,
  partner_nudges: true,
  lock_password_set: false,
  plan_prompt_done: false,
};

type SettingKey = keyof AppSettings;

function serialize(key: SettingKey, value: AppSettings[SettingKey]): string {
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return String(value);
  return String(value ?? '');
}

function deserialize<K extends SettingKey>(key: K, raw: string | undefined): AppSettings[K] {
  const fallback = DEFAULT_SETTINGS[key];
  if (raw === undefined) return fallback;
  if (typeof fallback === 'boolean') return (raw === '1' || raw === 'true') as AppSettings[K];
  if (typeof fallback === 'number') {
    const n = Number(raw);
    return (Number.isFinite(n) ? n : fallback) as AppSettings[K];
  }
  return raw as AppSettings[K];
}

export async function loadSettings(db: SQLiteDatabase): Promise<AppSettings> {
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    'SELECT key, value FROM app_settings',
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const result = { ...DEFAULT_SETTINGS };
  (Object.keys(DEFAULT_SETTINGS) as SettingKey[]).forEach((key) => {
    (result as Record<string, unknown>)[key] = deserialize(key, map.get(key));
  });
  return result;
}

export async function saveSetting<K extends SettingKey>(
  db: SQLiteDatabase,
  key: K,
  value: AppSettings[K],
): Promise<void> {
  await db.runAsync(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, serialize(key, value)],
  );
}

export async function saveSettings(db: SQLiteDatabase, patch: Partial<AppSettings>): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const key of Object.keys(patch) as SettingKey[]) {
      const value = patch[key];
      if (value === undefined) continue;
      await db.runAsync(
        'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [key, serialize(key, value)],
      );
    }
  });
}
