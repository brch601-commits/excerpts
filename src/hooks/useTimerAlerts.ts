import { useAudioPlayer } from 'expo-audio';
import { useEffect, useRef } from 'react';

import { hapticWarning } from '@/services/haptics';
import { computeTimerSnapshot } from '@/services/timers';
import { useApp } from '@/state/AppProvider';
import type { Task } from '@/types';

const timerDoneSound = require('../../assets/sounds/timer_done.wav');

/**
 * Watches the visible tasks and, the moment a running countdown crosses zero
 * while the app is in the foreground, plays the chime and a warning haptic.
 * (The scheduled local notification covers the backgrounded case.)
 */
export function useTimerAlerts(tasks: Task[], now: number): void {
  const { settings } = useApp();
  const player = useAudioPlayer(timerDoneSound);
  const previouslyOver = useRef<Map<number, boolean>>(new Map());

  useEffect(() => {
    const seen = new Set<number>();
    tasks.forEach((task) => {
      seen.add(task.id);
      const snap = computeTimerSnapshot(task, now);
      const was = previouslyOver.current.get(task.id);
      const isOver = snap.isOvertime && snap.running;
      if (was === false && isOver) {
        hapticWarning();
        if (settings.timer_sound_enabled) {
          try {
            player.seekTo(0).catch(() => undefined);
            player.play();
          } catch {
            /* audio session unavailable */
          }
        }
      }
      previouslyOver.current.set(task.id, isOver || snap.isOvertime);
    });
    previouslyOver.current.forEach((_, id) => {
      if (!seen.has(id)) previouslyOver.current.delete(id);
    });
  }, [tasks, now, player, settings.timer_sound_enabled]);
}
