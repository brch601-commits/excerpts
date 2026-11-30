import * as IntentLauncher from 'expo-intent-launcher';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { Linking, Platform } from 'react-native';

/**
 * Fingerprint-only gatekeeper.
 *
 * expo-local-authentication performs the live biometric prompt; the device
 * fallback (PIN / pattern / passcode) is disabled so the only way into the app
 * is the biometric sensor. expo-secure-store holds the "lock is armed" flag in
 * the hardware-backed keystore / keychain, so it cannot be flipped by editing
 * the SQLite file.
 */

const LOCK_ARMED_KEY = 'excerpts.lock.armed';

export interface BiometricAvailability {
  hasHardware: boolean;
  isEnrolled: boolean;
  supportsFingerprint: boolean;
  level: LocalAuthentication.SecurityLevel;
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
    level,
  };
}

export type AuthOutcome =
  | { ok: true }
  | { ok: false; reason: 'not_enrolled' | 'no_hardware' | 'cancelled' | 'lockout' | 'failed'; message: string };

export async function authenticateWithBiometrics(
  promptMessage = 'Scan fingerprint to unlock Excerpts',
): Promise<AuthOutcome> {
  const availability = await checkBiometrics();
  if (!availability.hasHardware) {
    return {
      ok: false,
      reason: 'no_hardware',
      message: 'This device has no fingerprint sensor, so Excerpts cannot be unlocked here.',
    };
  }
  if (!availability.isEnrolled) {
    return {
      ok: false,
      reason: 'not_enrolled',
      message: 'No fingerprint is enrolled on this phone yet. Add one in your phone settings, then come back.',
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
        return {
          ok: false,
          reason: 'lockout',
          message: 'Too many attempts. Wait a moment, then scan again.',
        };
      case 'not_enrolled':
        return {
          ok: false,
          reason: 'not_enrolled',
          message: 'No fingerprint is enrolled on this phone yet.',
        };
      default:
        return {
          ok: false,
          reason: 'failed',
          message: 'Fingerprint not recognised. Try again.',
        };
    }
  } catch {
    return { ok: false, reason: 'failed', message: 'The fingerprint sensor is unavailable right now.' };
  }
}

export async function armLock(): Promise<void> {
  await SecureStore.setItemAsync(LOCK_ARMED_KEY, '1', {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function isLockArmed(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(LOCK_ARMED_KEY)) === '1';
  } catch {
    return false;
  }
}

/** Sends the user to the OS screen where a fingerprint can be enrolled. */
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
