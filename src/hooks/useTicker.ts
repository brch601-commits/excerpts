import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Re-renders the caller once per `intervalMs` while `active` is true and the
 * app is in the foreground. Timer displays derive from Date.now() + persisted
 * timestamps, so the tick is purely cosmetic: a missed tick never loses time.
 */
export function useTicker(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    let interval: ReturnType<typeof setInterval> | null = setInterval(() => setNow(Date.now()), intervalMs);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setNow(Date.now());
        if (!interval) interval = setInterval(() => setNow(Date.now()), intervalMs);
      } else if (interval) {
        clearInterval(interval);
        interval = null;
      }
    });
    return () => {
      if (interval) clearInterval(interval);
      sub.remove();
    };
  }, [active, intervalMs]);

  return now;
}
