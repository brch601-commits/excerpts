import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import TimerNotification from '../../modules/timer-notification';
import { CHANNELS, ensureNotificationPermission, getNotificationPermissionStatus } from '@/services/notifications';
import type { TimerSnapshot } from '@/services/timers';
import type { Task } from '@/types';
import { format12h, toTimeString } from '@/utils/dates';

/**
 * The "timer running" entry in the notification bar.
 *
 * On Android the local TimerNotification module posts an ongoing notification
 * whose clock is Android's own chronometer, so it keeps counting down (and
 * past zero) with the app in the background or killed. Elsewhere — or if the
 * native module is missing — a sticky expo-notifications entry shows the end
 * time instead.
 */

const RUNNING_ID = 7001;
const FALLBACK_IDENTIFIER = 'excerpts-running-timer';

/**
 * @param opts.prompt ask for the notification permission if it is missing
 *   (true when the user just started a timer; false for silent re-posts).
 */
export async function showRunningTimerNotification(
  task: Task,
  snap: TimerSnapshot,
  opts: { prompt?: boolean } = {},
): Promise<void> {
  if (!snap.running || !task.active_timer_started_at) return;
  const allowed = opts.prompt ? await ensureNotificationPermission() : await getNotificationPermissionStatus();
  if (!allowed) return;

  const now = Date.now();
  const title = task.title;
  let text: string;
  let whenMillis: number;
  let countDown: boolean;

  if (snap.mode === 'countdown' && task.allocated_seconds > 0) {
    const endAt = now + Math.max(0, snap.remaining) * 1000;
    if (snap.isOvertime) {
      // Count up from the moment the allocation ran out.
      whenMillis = now - snap.overtime * 1000;
      countDown = false;
      text = 'Over the allocated time · tap to finish or pause';
    } else {
      whenMillis = endAt;
      countDown = true;
      text = `Ends at ${format12h(toTimeString(new Date(endAt)))} · tap to open`;
    }
  } else {
    whenMillis = now - snap.elapsed * 1000;
    countDown = false;
    text = 'Stopwatch running · tap to open';
  }

  if (Platform.OS === 'android' && TimerNotification) {
    try {
      TimerNotification.show(RUNNING_ID, title, text, whenMillis, countDown);
      return;
    } catch {
      /* fall back below */
    }
  }

  try {
    await Notifications.scheduleNotificationAsync({
      identifier: FALLBACK_IDENTIFIER,
      content: {
        title: `Timer running · ${title}`,
        body: text,
        sticky: true,
        autoDismiss: false,
        data: { kind: 'running-timer', taskId: task.id },
      },
      trigger: Platform.OS === 'android' ? { channelId: CHANNELS.reminders } : null,
    });
  } catch {
    /* ignore */
  }
}

export async function dismissRunningTimerNotification(): Promise<void> {
  if (Platform.OS === 'android' && TimerNotification) {
    try {
      TimerNotification.dismiss(RUNNING_ID);
    } catch {
      /* ignore */
    }
  }
  try {
    await Notifications.dismissNotificationAsync(FALLBACK_IDENTIFIER);
  } catch {
    /* ignore */
  }
}
