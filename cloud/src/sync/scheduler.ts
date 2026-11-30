import type { SQLiteDatabase } from 'expo-sqlite';
import { AppState } from 'react-native';

import { recordError } from '@/services/crashLog';
import { isOnline, subscribeNetwork } from '@/services/network';
import { getSupabase } from '@/services/supabase';
import { getSyncState, pendingChangeCount, runSync, type SyncHooks, type SyncReport } from '@/sync/engine';
import { createSupabaseSyncServer, localFiles } from '@/sync/supabaseServer';

export type SyncState = 'signed-out' | 'paused' | 'offline' | 'idle' | 'syncing' | 'error';

export interface SyncStatus {
  state: SyncState;
  lastSyncAt: string; // ISO or ''
  pending: number; // rows waiting to be pushed
  error: string;
  lastReport: SyncReport | null;
}

export interface SyncGate {
  userId: () => string | null;
  premium: () => boolean;
  enabled: () => boolean;
  cellularAllowed: () => boolean;
}

export type SyncReason = 'start' | 'foreground' | 'online' | 'change' | 'periodic' | 'manual' | 'sign-in' | 'plan';

const CHANGE_DEBOUNCE_MS = 4000;
const PERIODIC_MS = 10 * 60 * 1000;

/**
 * Decides *when* the engine runs: app comes to the foreground, the network
 * comes back, a few seconds after the last local change, every ten minutes
 * while open, and on demand. The gate decides *whether* (signed in, Plus
 * plan, sync switched on, allowed on this connection).
 */
export function createSyncController(db: SQLiteDatabase, gate: SyncGate, hooks?: SyncHooks) {
  let status: SyncStatus = { state: 'idle', lastSyncAt: '', pending: 0, error: '', lastReport: null };
  const listeners = new Set<(s: SyncStatus) => void>();
  const applied = new Set<(report: SyncReport) => void>();
  let changeTimer: ReturnType<typeof setTimeout> | null = null;
  let cellular = false;

  const emit = () => listeners.forEach((l) => l(status));
  const set = (patch: Partial<SyncStatus>) => {
    status = { ...status, ...patch };
    emit();
  };

  async function refreshCounters(): Promise<void> {
    try {
      const [pending, last] = await Promise.all([pendingChangeCount(db), getSyncState(db, 'last_sync_at')]);
      set({ pending, lastSyncAt: last });
    } catch {
      /* ignore */
    }
  }

  async function trigger(reason: SyncReason): Promise<SyncReport | null> {
    const userId = gate.userId();
    if (!userId) {
      set({ state: 'signed-out' });
      return null;
    }
    await refreshCounters();
    if (!gate.premium() || !gate.enabled()) {
      set({ state: 'paused' });
      return null;
    }
    if (cellular && !gate.cellularAllowed()) {
      set({ state: 'paused', error: 'Waiting for Wi-Fi' });
      return null;
    }
    if (!(await isOnline())) {
      set({ state: 'offline' });
      return null;
    }
    set({ state: 'syncing', error: '' });
    try {
      const report = await runSync({ db, server: createSupabaseSyncServer(getSupabase()), files: localFiles, userId, hooks });
      set({ state: report.errors.length ? 'error' : 'idle', error: report.errors[0] ?? '', lastReport: report });
      if (report.applied + report.deleted + report.mediaDownloaded > 0) applied.forEach((l) => l(report));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      recordError(e, `sync:${reason}`);
      set({ state: /connection|network|fetch/i.test(message) ? 'offline' : 'error', error: message });
    }
    await refreshCounters();
    return status.lastReport;
  }

  function noteLocalChange(): void {
    if (changeTimer) clearTimeout(changeTimer);
    changeTimer = setTimeout(() => {
      changeTimer = null;
      trigger('change').catch(() => undefined);
    }, CHANGE_DEBOUNCE_MS);
    refreshCounters().catch(() => undefined);
  }

  function start(): () => void {
    const appSub = AppState.addEventListener('change', (s) => {
      if (s === 'active') trigger('foreground').catch(() => undefined);
    });
    const netUnsub = subscribeNetwork((online, isCellular) => {
      cellular = isCellular;
      if (online) trigger('online').catch(() => undefined);
      else set({ state: status.state === 'syncing' ? status.state : 'offline' });
    });
    const interval = setInterval(() => trigger('periodic').catch(() => undefined), PERIODIC_MS);
    trigger('start').catch(() => undefined);
    return () => {
      appSub.remove();
      netUnsub();
      clearInterval(interval);
      if (changeTimer) clearTimeout(changeTimer);
    };
  }

  return {
    trigger,
    noteLocalChange,
    start,
    refreshCounters,
    status: () => status,
    subscribe(l: (s: SyncStatus) => void): () => void {
      listeners.add(l);
      l(status);
      return () => listeners.delete(l);
    },
    onApplied(l: (r: SyncReport) => void): () => void {
      applied.add(l);
      return () => applied.delete(l);
    },
  };
}

export type SyncController = ReturnType<typeof createSyncController>;
