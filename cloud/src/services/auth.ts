import * as Crypto from 'expo-crypto';
import * as IntentLauncher from 'expo-intent-launcher';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { Linking, Platform } from 'react-native';

/**
 * The gatekeeper — cloud edition.
 *
 * Two ways in, each optional, both allowed at once:
 *  - the phone's biometrics (fingerprint, face unlock / Face ID, Touch ID) via
 *    expo-local-authentication, with the OS PIN fallback disabled;
 *  - an Excerpts password, kept as a salted, stretched SHA-256 hash in the
 *    hardware-backed secure store (never in the SQLite file, never synced).
 * The "lock is armed" flag lives in the same store, so neither can be flipped
 * by editing the database.
 */

const LOCK_ARMED_KEY = 'excerpts.lock.armed';
const PASSWORD_KEY = 'excerpts.lock.password';
const HASH_ROUNDS = 1200;
const MIN_PASSWORD_LENGTH = 4;

export interface BiometricAvailability {
  hasHardware: boolean;
  isEnrolled: boolean;
  supportsFingerprint: boolean;
  supportsFace: boolean;
  level: LocalAuthentication.SecurityLevel;
  /** Human name of what the phone offers: "Face ID", "fingerprint", "face unlock"… */
  label: string;
}

function describe(types: LocalAuthentication.AuthenticationType[]): string {
  const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
  const finger = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
  if (Platform.OS === 'ios') {
    if (face) return 'Face ID';
    if (finger) return 'Touch ID';
    return 'biometrics';
  }
  if (face && finger) return 'fingerprint or face unlock';
  if (face) return 'face unlock';
  if (finger) return 'fingerprint';
  return 'biometrics';
}

export async function checkBiometrics(): Promise<BiometricAvailability> {
  const [hasHardware, isEnrolled, types, level] = await Promise.all([
    LocalAuthentication.hasHardwareAsync().catch(() => false),
    LocalAuthentication.isEnrolledAsync().catch(() => false),
    LocalAuthentication.supportedAuthenticationTypesAsync().catch(
      () => [] as LocalAuthentication.AuthenticationType[],
    ),
    LocalAuthentication.getEnrolledLevelAsync().catch(() => LocalAuthentication.SecurityLevel.NONE),
  ]);
  return {
    hasHardware,
    isEnrolled,
    supportsFingerprint: types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT),
    supportsFace: types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION),
    level,
    label: describe(types),
  };
}

export type AuthOutcome =
  | { ok: true }
  | { ok: false; reason: 'not_enrolled' | 'no_hardware' | 'cancelled' | 'lockout' | 'failed' | 'wrong_password' | 'wait'; message: string };

export async function authenticateWithBiometrics(promptMessage = 'Unlock Excerpts'): Promise<AuthOutcome> {
  const availability = await checkBiometrics();
  if (!availability.hasHardware) {
    return { ok: false, reason: 'no_hardware', message: 'This phone has no fingerprint or face sensor. Use your Excerpts password instead.' };
  }
  if (!availability.isEnrolled) {
    return {
      ok: false,
      reason: 'not_enrolled',
      message: `No ${availability.label} is enrolled on this phone yet. Add one in your phone settings, or use your Excerpts password.`,
    };
  }

  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      promptSubtitle: 'Excerpts',
      promptDescription: 'Your notes, journal and finances stay locked until you do.',
      cancelLabel: 'Cancel',
      disableDeviceFallback: true,
      fallbackLabel: '',
      biometricsSecurityLevel: 'strong',
      requireConfirmation: false,
    });
    if (result.success) return { ok: true };

    switch (result.error) {
      case 'user_cancel':
      case 'system_cancel':
      case 'app_cancel':
        return { ok: false, reason: 'cancelled', message: 'Unlock cancelled.' };
      case 'lockout':
        return { ok: false, reason: 'lockout', message: 'Too many attempts. Wait a moment, then try again — or use your password.' };
      case 'not_enrolled':
        return { ok: false, reason: 'not_enrolled', message: `No ${availability.label} is enrolled on this phone yet.` };
      default:
        return { ok: false, reason: 'failed', message: 'Not recognised. Try again.' };
    }
  } catch {
    return { ok: false, reason: 'failed', message: 'The sensor is unavailable right now.' };
  }
}

/* ------------------------------------------------------------------ password */

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function stretch(salt: string, password: string): Promise<string> {
  // Iterated SHA-256 over salt + password: slow enough to blunt guessing on a
  // stolen hash, fast enough (~0.3 s) to feel instant when you type it.
  let digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${password}`);
  for (let i = 0; i < HASH_ROUNDS; i += 1) {
    digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${digest}:${salt}:${i}`);
  }
  return digest;
}

export function passwordProblem(password: string, confirm?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (confirm !== undefined && confirm !== password) return 'The two entries do not match.';
  return null;
}

export async function setLockPassword(password: string): Promise<void> {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const salt = bytesToHex(await Crypto.getRandomBytesAsync(16));
  const hash = await stretch(salt, password);
  await SecureStore.setItemAsync(PASSWORD_KEY, `v1:${salt}:${hash}`, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  await armLock();
}

export async function clearLockPassword(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(PASSWORD_KEY);
  } catch {
    /* nothing stored */
  }
}

export async function hasLockPassword(): Promise<boolean> {
  try {
    return !!(await SecureStore.getItemAsync(PASSWORD_KEY));
  } catch {
    return false;
  }
}

let failedAttempts = 0;
let lockedUntil = 0;

/** Seconds to wait before another password attempt is accepted (0 = now). */
export function passwordWaitSeconds(): number {
  return Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
}

export async function authenticateWithPassword(password: string): Promise<AuthOutcome> {
  const wait = passwordWaitSeconds();
  if (wait > 0) return { ok: false, reason: 'wait', message: `Wait ${wait}s before trying again.` };
  let stored: string | null = null;
  try {
    stored = await SecureStore.getItemAsync(PASSWORD_KEY);
  } catch {
    stored = null;
  }
  if (!stored) return { ok: false, reason: 'failed', message: 'No password is set on this phone.' };
  const [, salt, hash] = stored.split(':');
  const candidate = await stretch(salt ?? '', password);
  // Constant-time comparison of the two hex digests.
  let diff = candidate.length ^ (hash ?? '').length;
  for (let i = 0; i < candidate.length; i += 1) diff |= candidate.charCodeAt(i) ^ (hash ?? '').charCodeAt(i);
  if (diff === 0) {
    failedAttempts = 0;
    lockedUntil = 0;
    return { ok: true };
  }
  failedAttempts += 1;
  if (failedAttempts >= 5) {
    // 30 s, 60 s, 2 min, 4 min… after each further batch of wrong guesses.
    lockedUntil = Date.now() + 30_000 * 2 ** Math.min(4, failedAttempts - 5);
    return { ok: false, reason: 'wait', message: `Too many wrong passwords. Wait ${passwordWaitSeconds()}s.` };
  }
  return { ok: false, reason: 'wrong_password', message: `Wrong password (${5 - failedAttempts} tries left before a pause).` };
}

/* ------------------------------------------------------------------ arming */

export async function armLock(): Promise<void> {
  await SecureStore.setItemAsync(LOCK_ARMED_KEY, '1', {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function disarmLock(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(LOCK_ARMED_KEY);
  } catch {
    /* nothing stored */
  }
}

export async function isLockArmed(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(LOCK_ARMED_KEY)) === '1';
  } catch {
    return false;
  }
}

/** Sends the user to the OS screen where a fingerprint / face can be enrolled. */
export async function openBiometricEnrollment(): Promise<void> {
  try {
    if (Platform.OS === 'android') {
      await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.SECURITY_SETTINGS);
      return;
    }
    await Linking.openSettings();
  } catch {
    try {
      await Linking.openSettings();
    } catch {
      /* nothing more we can do */
    }
  }
}
