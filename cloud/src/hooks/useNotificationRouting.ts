import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef } from 'react';

import { getTask } from '@/db/repositories/tasks';
import { readNotificationKind } from '@/services/notifications';
import { useLock } from '@/state/LockProvider';
import { todayKey } from '@/utils/dates';

/**
 * Routes notification taps to the right screen — but only once the
 * fingerprint gate is open, so a tap can never reveal content early.
 */
export function useNotificationRouting(): void {
  const router = useRouter();
  const db = useSQLiteContext();
  const { locked } = useLock();
  const pending = useRef<Notifications.NotificationResponse | null>(null);
  const handledIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    const handle = async (response: Notifications.NotificationResponse | null) => {
      const parsed = readNotificationKind(response);
      if (!parsed || !response) return;
      const id = `${response.notification.request.identifier}:${response.notification.date}:${JSON.stringify(response.notification.request.content.data ?? {})}`;
      if (handledIds.current.has(id)) return;
      handledIds.current.add(id);
      if (parsed.kind === 'end-of-day') {
        router.push('/wrap-up');
        return;
      }
      if (parsed.kind === 'morning') {
        router.push({ pathname: '/(tabs)/calendar', params: { date: todayKey(), plan: '1' } });
        return;
      }
      if (parsed.kind === 'fortress') {
        if (parsed.month) router.push({ pathname: '/fortress/[month]', params: { month: parsed.month } });
        else router.push('/fortress');
        return;
      }
      if (parsed.taskId) {
        const task = await getTask(db, parsed.taskId);
        router.push({ pathname: '/(tabs)/calendar', params: { date: task?.date ?? '' } });
      }
    };

    if (locked) return undefined;

    if (pending.current) {
      const p = pending.current;
      pending.current = null;
      handle(p).catch(() => undefined);
    } else {
      Notifications.getLastNotificationResponseAsync()
        .then((r) => handle(r))
        .catch(() => undefined);
    }

    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      handle(response).catch(() => undefined);
    });
    return () => sub.remove();
  }, [locked, router, db]);

  useEffect(() => {
    if (!locked) return undefined;
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      pending.current = response;
    });
    return () => sub.remove();
  }, [locked]);
}
