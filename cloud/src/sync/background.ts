import * as BackgroundTask from 'expo-background-task';
import { openDatabaseAsync } from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';

import { DATABASE_NAME, initializeDatabase } from '@/db/client';
import { loadSettings } from '@/db/repositories/settings';
import { isPremiumActive } from '@/services/premium';
import { getSupabase, isCloudConfigured } from '@/services/supabase';
import { getSyncState, runSync } from '@/sync/engine';
import { createSupabaseSyncServer, localFiles } from '@/sync/supabaseServer';
import { todayKey } from '@/utils/dates';

/**
 * Background sync while the app is closed. Android runs the task roughly
 * every 15 minutes or more (the OS decides, less often on battery saver);
 * it pushes what changed and pulls what other devices wrote.
 */
export const BACKGROUND_SYNC_TASK = 'excerpts-cloud-sync';

let defined = false;
export function defineBackgroundSyncTask(): void {
  if (defined) return;
  defined = true;
  try {
    TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
      try {
        const ok = await backgroundSyncOnce();
        return ok ? BackgroundTask.BackgroundTaskResult.Success : BackgroundTask.BackgroundTaskResult.Failed;
      } catch {
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
    });
  } catch {
    /* TaskManager unavailable (e.g. web) */
  }
}

/** One headless round: opens its own database connection, syncs if allowed, closes. */
export async function backgroundSyncOnce(): Promise<boolean> {
  if (!isCloudConfigured()) return false;
  const supabase = getSupabase();
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) return false;
  const db = await openDatabaseAsync(DATABASE_NAME);
  try {
    await initializeDatabase(db);
    const settings = await loadSettings(db);
    if (!settings.sync_enabled || !isPremiumActive(settings, todayKey())) return false;
    const bound = await getSyncState(db, 'user_id');
    if (bound !== userId) return false;
    await runSync({ db, server: createSupabaseSyncServer(supabase), files: localFiles, userId });
    return true;
  } finally {
    await db.closeAsync().catch(() => undefined);
  }
}

export async function registerBackgroundSync(): Promise<boolean> {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
    if (!(await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK))) {
      await BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, { minimumInterval: 15 });
    }
    return true;
  } catch {
    return false;
  }
}

export async function unregisterBackgroundSync(): Promise<void> {
  try {
    if (await TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK)) await BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK);
  } catch {
    /* ignore */
  }
}
