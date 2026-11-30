import { useSyncExternalStore } from 'react';

/**
 * Tiny store that tracks the steps between "process started" and "first
 * screen visible". The StartupGate watches it: if a step fails, or nothing
 * reports success within a few seconds, the splash gives way to a screen
 * that says which step is stuck and what the error was — instead of a
 * splash that never ends or an app that closes without a word.
 */

export type StartupStep = 'database' | 'settings' | 'account';
export type StepStatus = 'pending' | 'ok' | 'failed';

export interface StartupState {
  steps: Partial<Record<StartupStep, StepStatus>>;
  errors: { step: string; message: string }[];
  done: boolean;
  startedAt: number;
  attempt: number;
}

const STEP_LABELS: Record<StartupStep, string> = {
  database: 'Opening the database',
  settings: 'Loading your profile and settings',
  account: 'Checking the account',
};

export function stepLabel(step: StartupStep): string {
  return STEP_LABELS[step];
}

const listeners = new Set<() => void>();
let state: StartupState = { steps: {}, errors: [], done: false, startedAt: Date.now(), attempt: 0 };

function emit(next: StartupState): void {
  state = next;
  listeners.forEach((l) => {
    try {
      l();
    } catch {
      /* ignore */
    }
  });
}

/** Declares the steps this edition goes through, so the gate can list them before they report. */
export function expectStartupSteps(steps: StartupStep[]): void {
  const next = { ...state.steps };
  steps.forEach((s) => {
    if (!next[s]) next[s] = 'pending';
  });
  emit({ ...state, steps: next });
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}${error.stack ? `\n${error.stack}` : ''}`;
  try {
    return typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function markStep(step: StartupStep, status: StepStatus, error?: unknown): void {
  const errors = status === 'failed' ? [...state.errors, { step, message: describeError(error) }] : state.errors;
  emit({ ...state, steps: { ...state.steps, [step]: status }, errors });
}

export function markStartupDone(): void {
  if (state.done) return;
  emit({ ...state, done: true });
}

/** A new attempt (Try again): every step pending again, errors cleared. */
export function resetStartup(): void {
  const steps: StartupState['steps'] = {};
  (Object.keys(state.steps) as StartupStep[]).forEach((s) => {
    steps[s] = 'pending';
  });
  emit({ steps, errors: [], done: false, startedAt: Date.now(), attempt: state.attempt + 1 });
}

export function getStartupState(): StartupState {
  return state;
}

export function subscribeStartup(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useStartupState(): StartupState {
  return useSyncExternalStore(subscribeStartup, getStartupState, getStartupState);
}
