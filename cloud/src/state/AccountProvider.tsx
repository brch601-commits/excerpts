import type { Session, User } from '@supabase/supabase-js';
import { useSQLiteContext } from 'expo-sqlite';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { loadSettings, saveSettings } from '@/db/repositories/settings';
import { fetchProfile, getSession, providerOf, signOut as signOutOnServer, deleteAccountOnServer, type CloudProfile } from '@/services/account';
import { recordError } from '@/services/crashLog';
import { cancelNotification, scheduleEndOfDayPrompt, scheduleMorningPrompt, scheduleTaskReminder } from '@/services/notifications';
import { listPartners, type Partner } from '@/services/partners';
import { isPremiumActive } from '@/services/premium';
import { markStep } from '@/services/startup';
import { getSupabase, isCloudConfigured } from '@/services/supabase';
import { registerBackgroundSync, unregisterBackgroundSync } from '@/sync/background';
import { eraseLocalData, getSyncState, queueFullPush, setSyncState } from '@/sync/engine';
import { createSyncController, type SyncController, type SyncStatus } from '@/sync/scheduler';
import { useApp } from '@/state/AppProvider';
import { todayKey } from '@/utils/dates';

/**
 * Who is signed in, what plan they are on, and how the cloud is doing.
 *
 * Signed in + Plus plan  → the sync controller runs in the background.
 * Signed in + free       → everything stays on this phone; the account is
 *                          ready for the day they upgrade.
 * Offline                → the cached session and the cached plan status
 *                          keep working; nothing ever waits for the network.
 */

export type AccountConflict = { newUserId: string; previousUserId: string } | null;

interface AccountContextValue {
  configured: boolean;
  ready: boolean;
  session: Session | null;
  user: User | null;
  profile: CloudProfile | null;
  isPremium: boolean;
  premiumUntil: string | null;
  sync: SyncStatus;
  /** A different account than the one this phone's data belongs to just signed in. */
  conflict: AccountConflict;
  /** The user arrived through a password-reset link and must set a new password. */
  recovery: boolean;
  clearRecovery: () => void;
  resolveConflict: (choice: 'merge' | 'erase') => Promise<void>;
  refreshProfile: () => Promise<CloudProfile | null>;
  /** Accountability partners (cached on the phone; refreshed when online). */
  partners: Partner[];
  refreshPartners: () => Promise<Partner[]>;
  syncNow: () => Promise<void>;
  signOut: (opts?: { erase?: boolean }) => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AccountContext = createContext<AccountContextValue | null>(null);

const PROFILE_REFRESH_MS = 5 * 60 * 1000;
const SESSION_WAIT_MS = 6_000;

export function AccountProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const { settings, today, dataVersion, bumpData, updateSettings, reloadSettings, refreshProfile: refreshLocalProfile } = useApp();
  const configured = isCloudConfigured();

  const [ready, setReady] = useState(!configured);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<CloudProfile | null>(null);
  const [conflict, setConflict] = useState<AccountConflict>(null);
  const [recovery, setRecovery] = useState(false);
  const [sync, setSync] = useState<SyncStatus>({ state: 'signed-out', lastSyncAt: '', pending: 0, error: '', lastReport: null });
  const [partners, setPartners] = useState<Partner[]>([]);
  const lastProfileRefresh = useRef(0);

  const user = session?.user ?? null;
  const premiumUntil = profile?.premium_until ?? (settings.premium_until || null);
  const isPremium = isPremiumActive({ premium_until: premiumUntil ?? '' }, today);

  // Gate values the controller reads at trigger time (refs so the closure stays fresh).
  const gateRef = useRef({ userId: null as string | null, premium: false, enabled: true, cellular: true, bound: false });
  gateRef.current = {
    userId: user?.id ?? null,
    premium: isPremium,
    enabled: settings.sync_enabled,
    cellular: settings.sync_on_cellular,
    bound: gateRef.current.bound,
  };

  const controller: SyncController = useMemo(
    () =>
      createSyncController(
        db,
        {
          userId: () => (gateRef.current.bound ? gateRef.current.userId : null),
          premium: () => gateRef.current.premium,
          enabled: () => gateRef.current.enabled,
          cellularAllowed: () => gateRef.current.cellular,
        },
        syncHooks,
      ),
    [db],
  );

  /* ---------------------------------------------------------- session */
  useEffect(() => {
    if (!configured) {
      markStep('account', 'ok');
      return undefined;
    }
    let cancelled = false;
    // Reading the cached session is local, but an expired token triggers a refresh over
    // the network; never let that hold the first screen for more than a few seconds —
    // onAuthStateChange delivers the session whenever it does arrive.
    const timeout = new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), SESSION_WAIT_MS));
    Promise.race([getSession(), timeout])
      .then((s) => {
        if (cancelled) return;
        if (s !== 'timeout') setSession(s);
        setReady(true);
        markStep('account', 'ok');
      })
      .catch((e) => {
        // A cached session that cannot be read is not fatal: the app opens signed out.
        recordError(e, 'getSession');
        setReady(true);
        markStep('account', 'ok');
      });
    let unsubscribe: (() => void) | null = null;
    try {
      const { data: sub } = getSupabase().auth.onAuthStateChange((event, s) => {
        setSession(s);
        if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      });
      unsubscribe = () => sub.subscription.unsubscribe();
    } catch (e) {
      recordError(e, 'onAuthStateChange');
      setReady(true);
      markStep('account', 'failed', e);
    }
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [configured]);

  /* -------------------------------------------------- bind + profile */
  const refreshProfile = useCallback(async (): Promise<CloudProfile | null> => {
    if (!user) return null;
    try {
      const p = await fetchProfile(user);
      lastProfileRefresh.current = Date.now();
      setProfile(p);
      const patch: Parameters<typeof updateSettings>[0] = {
        premium_until: p?.premium_until ?? '',
        premium_checked_at: new Date().toISOString(),
        account_email: p?.email ?? user.email ?? '',
        account_provider: providerOf(user),
      };
      await updateSettings(patch);
      // A name chosen on another device (or at sign-up) fills the local profile when it is still empty.
      if (p?.display_name) {
        const local = await db.getFirstAsync<{ display_name: string }>('SELECT display_name FROM user_profile WHERE id = 1');
        if (local && !local.display_name.trim()) {
          await db.runAsync('UPDATE user_profile SET display_name = ? WHERE id = 1', [p.display_name]);
          await refreshLocalProfile();
        }
      }
      return p;
    } catch (e) {
      recordError(e, 'refreshProfile');
      return null;
    }
  }, [user, db, updateSettings, refreshLocalProfile]);

  const refreshPartners = useCallback(async (): Promise<Partner[]> => {
    if (!user) {
      setPartners([]);
      return [];
    }
    try {
      const list = await listPartners();
      setPartners(list);
      await setSyncState(db, 'partners_cache', JSON.stringify(list));
      return list;
    } catch {
      return partners;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, db]);

  // Cached partners are available offline the moment the app opens.
  useEffect(() => {
    getSyncState(db, 'partners_cache')
      .then((raw) => {
        if (raw) setPartners(JSON.parse(raw) as Partner[]);
      })
      .catch(() => undefined);
  }, [db]);

  useEffect(() => {
    if (!user) {
      gateRef.current.bound = false;
      setProfile(null);
      setSync((s) => ({ ...s, state: 'signed-out' }));
      return;
    }
    let cancelled = false;
    (async () => {
      const bound = await getSyncState(db, 'user_id');
      if (cancelled) return;
      if (!bound) {
        await setSyncState(db, 'user_id', user.id);
        await queueFullPush(db);
        gateRef.current.bound = true;
      } else if (bound === user.id) {
        gateRef.current.bound = true;
      } else {
        gateRef.current.bound = false;
        setConflict({ newUserId: user.id, previousUserId: bound });
      }
      await updateSettings({ account_email: user.email ?? '', account_provider: providerOf(user) });
      await refreshProfile();
      refreshPartners().catch(() => undefined);
      controller.trigger('sign-in').catch(() => undefined);
    })().catch((e) => recordError(e, 'bindAccount'));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, db]);

  const resolveConflict = useCallback(
    async (choice: 'merge' | 'erase') => {
      if (!conflict || !user) return;
      if (choice === 'erase') {
        await eraseLocalData(db);
        await saveSettings(db, { premium_until: '', premium_checked_at: '', upsell_shown_date: '', fortress_seen_month: '' });
        await refreshLocalProfile();
        bumpData();
      } else {
        await queueFullPush(db);
      }
      await setSyncState(db, 'user_id', user.id);
      await setSyncState(db, 'pull_cursor', '');
      gateRef.current.bound = true;
      setConflict(null);
      controller.trigger('sign-in').catch(() => undefined);
    },
    [conflict, user, db, refreshLocalProfile, bumpData, controller],
  );

  // Refresh the plan status when the app comes back (at most every five minutes).
  useEffect(() => {
    if (!user) return undefined;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && Date.now() - lastProfileRefresh.current > PROFILE_REFRESH_MS) {
        refreshProfile().catch(() => undefined);
        refreshPartners().catch(() => undefined);
      }
    });
    return () => sub.remove();
  }, [user, refreshProfile, refreshPartners]);

  /* ------------------------------------------------------------ sync */
  useEffect(() => controller.subscribe(setSync), [controller]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  keepVideosRef.current = settings.keep_videos_local;
  useEffect(
    () =>
      controller.onApplied(() => {
        bumpData();
        (async () => {
          const before = settingsRef.current;
          await reloadSettings();
          const after = await loadSettings(db);
          await rescheduleFromSyncedSettings(db, before, after);
          await reloadSettings();
        })().catch(() => undefined);
        refreshLocalProfile().catch(() => undefined);
        repairReminders(db).catch(() => undefined);
      }),
    [controller, bumpData, reloadSettings, refreshLocalProfile, db],
  );
  useEffect(() => controller.start(), [controller]);
  useEffect(() => {
    controller.noteLocalChange();
  }, [controller, dataVersion]);
  useEffect(() => {
    controller.trigger('plan').catch(() => undefined);
    if (user && isPremium && settings.sync_enabled) registerBackgroundSync().catch(() => undefined);
    else unregisterBackgroundSync().catch(() => undefined);
  }, [controller, user, isPremium, settings.sync_enabled]);

  const syncNow = useCallback(async () => {
    await controller.trigger('manual');
  }, [controller]);

  /* --------------------------------------------------------- sign out */
  const signOut = useCallback(
    async (opts?: { erase?: boolean }) => {
      await signOutOnServer();
      setSession(null);
      setProfile(null);
      setPartners([]);
      await setSyncState(db, 'partners_cache', '');
      if (opts?.erase) {
        await eraseLocalData(db);
        await saveSettings(db, { premium_until: '', premium_checked_at: '', account_email: '', account_provider: '', upsell_shown_date: '', fortress_seen_month: '' });
        await refreshLocalProfile();
        bumpData();
      } else {
        await saveSettings(db, { account_email: '', account_provider: '' });
      }
      await updateSettings({});
      await unregisterBackgroundSync();
    },
    [db, refreshLocalProfile, bumpData, updateSettings],
  );

  const deleteAccount = useCallback(async () => {
    await deleteAccountOnServer();
    await signOut({ erase: true });
  }, [signOut]);

  // Keep the local settings copy fresh after any save above.
  useEffect(() => {
    loadSettings(db).catch(() => undefined);
  }, [db, session]);

  const value = useMemo<AccountContextValue>(
    () => ({
      configured,
      ready,
      session,
      user,
      profile,
      isPremium,
      premiumUntil,
      sync,
      conflict,
      recovery,
      clearRecovery: () => setRecovery(false),
      resolveConflict,
      refreshProfile,
      partners,
      refreshPartners,
      syncNow,
      signOut,
      deleteAccount,
    }),
    [configured, ready, session, user, profile, isPremium, premiumUntil, sync, conflict, recovery, resolveConflict, refreshProfile, partners, refreshPartners, syncNow, signOut, deleteAccount],
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error('useAccount must be used inside <AccountProvider>');
  return ctx;
}

/** Reminder scheduling for tasks that arrive from other devices; video retention per setting. */
const keepVideosRef = { current: false };
const syncHooks = {
  scheduleReminder: (task: { id: number; title: string; reminder_at: string }) => scheduleTaskReminder(task),
  discardUploadedVideos: () => !keepVideosRef.current,
};

/**
 * Prompt times are synced preferences; the notifications behind them are
 * per device. When a synced time changes, move this device's alarm — writing
 * only the device-only id columns, so nothing echoes back to the cloud.
 */
async function rescheduleFromSyncedSettings(db: ReturnType<typeof useSQLiteContext>, before: AppSettingsLike, after: AppSettingsLike): Promise<void> {
  if (before.end_of_day_time !== after.end_of_day_time) {
    const id = await scheduleEndOfDayPrompt(after.end_of_day_time, after.end_of_day_notification_id);
    await saveSettings(db, { end_of_day_notification_id: id ?? '' });
  }
  if (before.morning_time !== after.morning_time || before.morning_enabled !== after.morning_enabled) {
    let id: string | null = null;
    if (after.morning_enabled) id = await scheduleMorningPrompt(after.morning_time, after.morning_notification_id);
    else await cancelNotification(after.morning_notification_id);
    await saveSettings(db, { morning_notification_id: id ?? '' });
  }
}

type AppSettingsLike = { end_of_day_time: string; end_of_day_notification_id: string; morning_time: string; morning_enabled: boolean; morning_notification_id: string };

/** Tasks that arrived in a background sync have no local alarm yet; schedule them. */
async function repairReminders(db: ReturnType<typeof useSQLiteContext>): Promise<void> {
  const rows = await db.getAllAsync<{ id: number; uuid: string | null; title: string; reminder_at: string }>(
    "SELECT id, uuid, title, reminder_at FROM tasks WHERE is_completed = 0 AND reminder_at IS NOT NULL AND (notification_id IS NULL OR notification_id = '') AND reminder_at > ?",
    [new Date().toISOString()],
  );
  for (const t of rows) {
    const id = await scheduleTaskReminder(t);
    if (!id) continue;
    // A device-only column changed: keep the echo out of the sync log.
    const before = (await db.getFirstAsync<{ m: number | null }>('SELECT MAX(id) AS m FROM sync_changes'))?.m ?? 0;
    await db.runAsync('UPDATE tasks SET notification_id = ? WHERE id = ?', [id, t.id]);
    if (t.uuid) await db.runAsync("DELETE FROM sync_changes WHERE id > ? AND table_name = 'tasks' AND row_uuid = ?", [before, t.uuid]);
  }
}
