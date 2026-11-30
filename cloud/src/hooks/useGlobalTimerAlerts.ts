import { useAudioPlayer } from 'expo-audio';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { getRunningTasks } from '@/db/repositories/tasks';
import { hapticWarning } from '@/services/haptics';
import { showRunningTimerNotification } from '@/services/timerNotification';
import { computeTimerSnapshot } from '@/services/timers';
import { useApp } from '@/state/AppProvider';
import type { Task } from '@/types';

const timerDoneSound = require('../../assets/sounds/timer_done.wav');

/**
 * Mounted once at the root, on every screen:
 *  - the moment a running countdown crosses zero in the foreground, play the
 *    chime, buzz, and switch the notification-bar entry to "over time";
 *  - whenever the app comes to the foreground, re-post the notification-bar
 *    entry for the running task (covers restarts and the overtime switch
 *    while the app was in the background).
 * The scheduled expiry notification covers the beep when the app is closed.
 */
export function useGlobalTimerAlerts(): void {
  const db = useSQLiteContext();
  const { settings, dataVersion } = useApp();
  const player = useAudioPlayer(timerDoneSound);
  const [running, setRunning] = useState<Task[]>([]);
  const overtimeSeen = useRef<Set<number>>(new Set());

  // Running tasks change only through the timer engine, which bumps dataVersion.
  useEffect(() => {
    let cancelled = false;
    getRunningTasks(db)
      .then((rows) => {
        if (cancelled) return;
        setRunning(rows);
        rows.forEach((task) => {
          const snap = computeTimerSnapshot(task);
          if (snap.isOvertime) overtimeSeen.current.add(task.id);
          else overtimeSeen.current.delete(task.id);
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [db, dataVersion]);

  // Re-post the bar entry when the app returns to the foreground.
  useEffect(() => {
    const post = () => {
      running.forEach((task) => {
        showRunningTimerNotification(task, computeTimerSnapshot(task)).catch(() => undefined);
      });
    };
    if (AppState.currentState === 'active') post();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') post();
    });
    return () => sub.remove();
  }, [running]);

  // One-second watch for the zero crossing while in the foreground.
  useEffect(() => {
    if (running.length === 0) return undefined;
    const tick = () => {
      if (AppState.currentState !== 'active') return;
      running.forEach((task) => {
        const snap = computeTimerSnapshot(task);
        if (snap.isOvertime && !overtimeSeen.current.has(task.id)) {
          overtimeSeen.current.add(task.id);
          hapticWarning();
          if (settings.timer_sound_enabled) {
            try {
              player.seekTo(0).catch(() => undefined);
              player.play();
            } catch {
              /* audio session unavailable */
            }
          }
          showRunningTimerNotification(task, snap).catch(() => undefined);
        }
      });
    };
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [running, player, settings.timer_sound_enabled]);
}
