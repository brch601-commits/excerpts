import { useSQLiteContext } from 'expo-sqlite';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { getProfile } from '@/db/repositories/profile';
import { loadSettings, saveSettings } from '@/db/repositories/settings';
import { recordError } from '@/services/crashLog';
import { setHapticsEnabled } from '@/services/haptics';
import { cancelNotification, configureNotifications, scheduleEndOfDayPrompt, scheduleFortressPrompt, scheduleMorningPrompt } from '@/services/notifications';
import { markStep } from '@/services/startup';
import type { AppSettings, DateKey, UserProfile } from '@/types';
import { msUntilNextMidnight, todayKey } from '@/utils/dates';

interface AppContextValue {
  ready: boolean;
  profile: UserProfile | null;
  settings: AppSettings;
  today: DateKey;
  /** Increments whenever any screen mutates data; others re-query on change. */
  dataVersion: number;
  bumpData: () => void;
  refreshProfile: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  /** Re-reads settings written outside the provider (e.g. by cloud sync). */
  reloadSettings: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [today, setToday] = useState<DateKey>(todayKey());
  const [dataVersion, setDataVersion] = useState(0);
  const midnightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshProfile = useCallback(async () => {
    setProfile(await getProfile(db));
  }, [db]);

  const reloadSettings = useCallback(async () => {
    const next = await loadSettings(db);
    setSettings(next);
    setHapticsEnabled(next.haptics_enabled);
  }, [db]);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      await saveSettings(db, patch);
      const next = await loadSettings(db);
      setSettings(next);
      setHapticsEnabled(next.haptics_enabled);
      if (patch.end_of_day_time !== undefined) {
        const id = await scheduleEndOfDayPrompt(next.end_of_day_time, next.end_of_day_notification_id);
        await saveSettings(db, { end_of_day_notification_id: id ?? '' });
        setSettings(await loadSettings(db));
      }
      if (patch.morning_time !== undefined || patch.morning_enabled !== undefined) {
        let id: string | null = null;
        if (next.morning_enabled) {
          id = await scheduleMorningPrompt(next.morning_time, next.morning_notification_id);
        } else {
          await cancelNotification(next.morning_notification_id);
        }
        await saveSettings(db, { morning_notification_id: id ?? '' });
        setSettings(await loadSettings(db));
      }
      if (patch.fortress_enabled !== undefined) {
        const month = todayKey().slice(0, 7);
        let id: string | null = null;
        if (next.fortress_enabled) {
          id = await scheduleFortressPrompt(month, next.fortress_notification_id);
        } else {
          await cancelNotification(next.fortress_notification_id);
        }
        await saveSettings(db, { fortress_notification_id: id ?? '', fortress_notification_month: next.fortress_enabled ? month : '' });
        setSettings(await loadSettings(db));
      }
    },
    [db],
  );

  const bumpData = useCallback(() => setDataVersion((v) => v + 1), []);

  // Initial load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [p, s] = await Promise.all([getProfile(db), loadSettings(db)]);
        if (cancelled) return;
        setProfile(p);
        setSettings(s);
        setHapticsEnabled(s.haptics_enabled);
        setReady(true);
        markStep('settings', 'ok');
        configureNotifications().catch(() => undefined);
      } catch (e) {
        // Reported to the StartupGate, which shows the error instead of an endless splash.
        markStep('settings', 'failed', e);
        recordError(e, 'settings');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db]);

  // Midnight rollover: keep `today` accurate while the app stays open or resumes on a new day.
  useEffect(() => {
    const arm = () => {
      if (midnightTimer.current) clearTimeout(midnightTimer.current);
      midnightTimer.current = setTimeout(() => {
        setToday(todayKey());
        arm();
      }, msUntilNextMidnight());
    };
    arm();
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        const now = todayKey();
        setToday((prev) => (prev === now ? prev : now));
        arm();
      }
    });
    const minuteTick = setInterval(() => {
      const now = todayKey();
      setToday((prev) => (prev === now ? prev : now));
    }, 60_000);
    return () => {
      if (midnightTimer.current) clearTimeout(midnightTimer.current);
      clearInterval(minuteTick);
      sub.remove();
    };
  }, []);

  const value = useMemo<AppContextValue | null>(() => {
    if (!settings) return null;
    return {
      ready,
      profile,
      settings,
      today,
      dataVersion,
      bumpData,
      refreshProfile,
      updateSettings,
      reloadSettings,
    };
  }, [ready, profile, settings, today, dataVersion, bumpData, refreshProfile, updateSettings, reloadSettings]);

  if (!value) return null;
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}
