import * as ScreenCapture from 'expo-screen-capture';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { authenticateWithBiometrics, authenticateWithPassword, isLockArmed, type AuthOutcome } from '@/services/auth';
import { isLockSuspended } from '@/state/lockSuspension';
import { useApp } from '@/state/AppProvider';

interface LockContextValue {
  /** True while the gate is closed. */
  locked: boolean;
  /** Which ways in are enabled on this device. */
  methods: { biometric: boolean; password: boolean };
  /** True while the app is inactive (app switcher, biometric sheet) — content is masked. */
  curtain: boolean;
  /** Whether the gate is armed at all (false only during first-run onboarding). */
  armed: boolean;
  busy: boolean;
  message: string | null;
  attemptUnlock: () => Promise<AuthOutcome>;
  unlockWithPassword: (password: string) => Promise<AuthOutcome>;
  lockNow: () => void;
  /** Called right after onboarding succeeds so the gate arms without re-prompting. */
  markArmedAndUnlocked: () => void;
}

const LockContext = createContext<LockContextValue | null>(null);

const REAUTH_GRACE_MS = 1500;

export function LockProvider({ children }: { children: React.ReactNode }) {
  const { profile, settings } = useApp();
  const onboarded = profile?.onboarding_completed === 1;
  // Cloud edition: the lock is a choice (Settings → Security) — biometrics, a
  // password, or both.
  const biometric = profile?.fingerprint_enabled === 1;
  const password = settings.lock_password_set;
  const lockWanted = settings.lock_enabled && (biometric || password);

  const [armed, setArmed] = useState<boolean>(onboarded && lockWanted);
  const [locked, setLocked] = useState<boolean>(onboarded && lockWanted);
  const [curtain, setCurtain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const authenticating = useRef(false);
  const lastUnlockAt = useRef(0);
  const lockedRef = useRef(locked);
  const armedRef = useRef(armed);
  lockedRef.current = locked;
  armedRef.current = armed;

  // Arm from SecureStore / profile on first load.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await isLockArmed();
      if (cancelled) return;
      if (!lockWanted) {
        setArmed(false);
        setLocked(false);
        return;
      }
      if (stored || onboarded) {
        setArmed(true);
        if (!lastUnlockAt.current) setLocked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [onboarded, lockWanted]);

  // Hide app content from the recent-apps switcher / screenshots (FLAG_SECURE on
  // Android). The user can switch this off in Settings → Security.
  useEffect(() => {
    if (settings.block_screenshots) {
      ScreenCapture.preventScreenCaptureAsync('excerpts-privacy').catch(() => undefined);
    } else {
      ScreenCapture.allowScreenCaptureAsync('excerpts-privacy').catch(() => undefined);
    }
    return () => {
      ScreenCapture.allowScreenCaptureAsync('excerpts-privacy').catch(() => undefined);
    };
  }, [settings.block_screenshots]);

  const biometricRef = useRef(biometric);
  biometricRef.current = biometric;

  const attemptUnlock = useCallback(async (): Promise<AuthOutcome> => {
    if (!biometricRef.current) return { ok: false, reason: 'no_hardware', message: 'Enter your Excerpts password to unlock.' };
    if (authenticating.current) return { ok: false, reason: 'cancelled', message: 'Already scanning.' };
    authenticating.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const outcome = await authenticateWithBiometrics();
      if (outcome.ok) {
        lastUnlockAt.current = Date.now();
        setLocked(false);
        setMessage(null);
      } else {
        setMessage(outcome.message);
      }
      return outcome;
    } finally {
      setBusy(false);
      // The biometric sheet bounces AppState (inactive/background → active) on
      // both platforms; keep the flag up briefly so that bounce can't re-lock.
      setTimeout(() => {
        authenticating.current = false;
      }, 700);
    }
  }, []);

  const unlockWithPassword = useCallback(async (candidate: string): Promise<AuthOutcome> => {
    setBusy(true);
    try {
      const outcome = await authenticateWithPassword(candidate);
      if (outcome.ok) {
        lastUnlockAt.current = Date.now();
        setLocked(false);
        setMessage(null);
      } else {
        setMessage(outcome.message);
      }
      return outcome;
    } finally {
      setBusy(false);
    }
  }, []);

  const lockNow = useCallback(() => {
    if (!armedRef.current) return;
    setLocked(true);
    setMessage(null);
  }, []);

  const markArmedAndUnlocked = useCallback(() => {
    lastUnlockAt.current = Date.now();
    setArmed(true);
    setLocked(false);
  }, []);

  // Re-lock when the app leaves the foreground; auto-prompt when it returns.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'inactive') {
        setCurtain(true);
        return;
      }
      if (state === 'background') {
        setCurtain(true);
        if (!armedRef.current || authenticating.current) return;
        if (Date.now() - lastUnlockAt.current < REAUTH_GRACE_MS) return;
        if (isLockSuspended()) return; // our own picker / camera / permission dialog is in front
        setLocked(true);
        return;
      }
      if (state === 'active') {
        setCurtain(false);
        if (armedRef.current && lockedRef.current && biometricRef.current && !authenticating.current) {
          setTimeout(() => {
            if (lockedRef.current && !authenticating.current) attemptUnlock().catch(() => undefined);
          }, 250);
        }
      }
    });
    return () => sub.remove();
  }, [attemptUnlock]);

  // Cold start: prompt immediately once the gate is armed (biometrics only — a
  // password is typed on the lock screen itself).
  useEffect(() => {
    if (armed && locked && biometric && !authenticating.current && AppState.currentState === 'active') {
      const t = setTimeout(() => attemptUnlock().catch(() => undefined), 350);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [armed, locked, biometric, attemptUnlock]);

  const value = useMemo<LockContextValue>(
    () => ({ locked: armed && locked, methods: { biometric, password }, curtain, armed, busy, message, attemptUnlock, unlockWithPassword, lockNow, markArmedAndUnlocked }),
    [armed, locked, biometric, password, curtain, busy, message, attemptUnlock, unlockWithPassword, lockNow, markArmedAndUnlocked],
  );

  return <LockContext.Provider value={value}>{children}</LockContext.Provider>;
}

export function useLock(): LockContextValue {
  const ctx = useContext(LockContext);
  if (!ctx) throw new Error('useLock must be used inside <LockProvider>');
  return ctx;
}
