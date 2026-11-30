/**
 * Android reports AppState "background" while a system activity we launched
 * (photo picker, camera, permission dialog, settings page) is in front.
 * Re-locking in that situation would demand a fingerprint after every photo.
 * Flows that intentionally hand control to the OS mark a short suspension
 * window; the gate still arms for everything else (home button, app switch).
 */
let suspendedUntil = 0;

export function suspendLock(ms: number): void {
  suspendedUntil = Math.max(suspendedUntil, Date.now() + ms);
}

export function resumeLock(): void {
  suspendedUntil = 0;
}

export function isLockSuspended(): boolean {
  return Date.now() < suspendedUntil;
}
