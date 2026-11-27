import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { Task } from '@/types';
import { resumeLock, suspendLock } from '@/state/lockSuspension';
import { parseTimeString } from '@/utils/dates';

/**
 * Local-only notifications. The expo-notifications plugin is configured with
 * enableRemoteNotifications: false, so no push token is ever requested and no
 * Firebase / APNs round-trip exists. Everything below schedules on-device
 * alarms through the OS.
 */

export const CHANNELS = {
  timers: 'timers',
  reminders: 'reminders',
  reflection: 'reflection',
} as const;

export const TIMER_SOUND = 'timer_done.wav';

let configured = false;

export async function configureNotifications(): Promise<void> {
  if (configured) return;
  configured = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNELS.timers, {
      name: 'Task timers',
      description: 'Fires when a task countdown reaches zero.',
      importance: Notifications.AndroidImportance.MAX,
      sound: TIMER_SOUND,
      vibrationPattern: [0, 300, 150, 300],
      enableVibrate: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
    await Notifications.setNotificationChannelAsync(CHANNELS.reminders, {
      name: 'Task reminders',
      description: 'Alarms you set on individual tasks.',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      enableVibrate: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
    await Notifications.setNotificationChannelAsync(CHANNELS.reflection, {
      name: 'End of day reflection',
      description: 'The evening prompt to write three things you are grateful for.',
      importance: Notifications.AndroidImportance.DEFAULT,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }
}

export async function getNotificationPermissionStatus(): Promise<boolean> {
  try {
    const current = await Notifications.getPermissionsAsync();
    return current.granted || current.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED;
  } catch {
    return false;
  }
}

/** Asks once; returns whether local notifications may be shown. */
export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    await configureNotifications();
    if (await getNotificationPermissionStatus()) return true;
    suspendLock(60_000); // the OS permission dialog backgrounds the activity on Android
    try {
      const result = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowSound: true, allowBadge: false },
      });
      return result.granted || result.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED;
    } finally {
      resumeLock();
    }
  } catch {
    return false;
  }
}

/** Android 12+: exact alarms make timer alerts land on the second. */
export async function ensureExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  try {
    const current = await Notifications.getExactAlarmPermissionsAsync();
    if (current.granted) return true;
    suspendLock(3 * 60_000); // opens the system "Alarms & reminders" page
    try {
      const result = await Notifications.requestExactAlarmPermissionsAsync();
      return result.granted;
    } finally {
      resumeLock();
    }
  } catch {
    return false;
  }
}

export async function cancelNotification(id: string | null | undefined): Promise<void> {
  if (!id) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    /* already fired or never existed */
  }
}

function dateTrigger(date: Date, channelId: string): Notifications.NotificationTriggerInput {
  return {
    type: Notifications.SchedulableTriggerInputTypes.DATE,
    date,
    channelId,
  };
}

/** Schedules the alarm for a task reminder; returns the notification id. */
export async function scheduleTaskReminder(task: Pick<Task, 'id' | 'title' | 'reminder_at'>): Promise<string | null> {
  if (!task.reminder_at) return null;
  const fireAt = new Date(task.reminder_at);
  if (Number.isNaN(fireAt.getTime()) || fireAt.getTime() <= Date.now() + 1000) return null;
  const allowed = await ensureNotificationPermission();
  if (!allowed) return null;
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Task reminder',
        body: task.title,
        sound: 'default',
        data: { kind: 'task-reminder', taskId: task.id },
      },
      trigger: dateTrigger(fireAt, CHANNELS.reminders),
    });
  } catch {
    return null;
  }
}

/** Schedules the "allocated time reached" alert for a running countdown. */
export async function scheduleTimerExpiry(
  task: Pick<Task, 'id' | 'title'>,
  fireAt: Date,
): Promise<string | null> {
  if (fireAt.getTime() <= Date.now() + 500) return null;
  const allowed = await ensureNotificationPermission();
  if (!allowed) return null;
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Time is up',
        body: `${task.title} — allocated time reached. Overtime is now being tracked.`,
        sound: TIMER_SOUND,
        data: { kind: 'timer-expiry', taskId: task.id },
      },
      trigger: dateTrigger(fireAt, CHANNELS.timers),
    });
  } catch {
    return null;
  }
}

/** Daily evening prompt. Returns the new notification id (or null if denied). */
export async function scheduleEndOfDayPrompt(
  time: string,
  previousId: string | null | undefined,
): Promise<string | null> {
  await cancelNotification(previousId);
  const allowed = await ensureNotificationPermission();
  if (!allowed) return null;
  const { hour, minute } = parseTimeString(time);
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Wrap up your day',
        body: 'What are three things you are grateful for today?',
        sound: 'default',
        data: { kind: 'end-of-day' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour,
        minute,
        channelId: CHANNELS.reflection,
      },
    });
  } catch {
    return null;
  }
}

export type NotificationKind = 'task-reminder' | 'timer-expiry' | 'end-of-day';

export function readNotificationKind(
  response: Notifications.NotificationResponse | null | undefined,
): { kind: NotificationKind; taskId?: number } | null {
  const data = response?.notification?.request?.content?.data as
    | { kind?: NotificationKind; taskId?: number }
    | undefined;
  if (!data?.kind) return null;
  return { kind: data.kind, taskId: data.taskId };
}
