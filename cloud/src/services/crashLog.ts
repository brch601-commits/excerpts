import { File, Paths } from 'expo-file-system';
import { Alert } from 'react-native';

/**
 * Last-resort safety net. In a release build an uncaught JavaScript error
 * closes the app with no message. Instead we:
 *   1. write the error to <documents>/last-error.txt (viewable in Settings → About),
 *   2. show a plain alert,
 *   3. keep the app running.
 */

const FILE_NAME = 'last-error.txt';
const MAX_ENTRIES = 5;
let installed = false;
let alertOpen = false;

function describe(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}${error.stack ? `\n${error.stack.split('\n').slice(0, 12).join('\n')}` : ''}`;
  }
  try {
    return typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function recordError(error: unknown, context: string): void {
  try {
    const entry = `${new Date().toISOString()} [${context}]\n${describe(error)}\n`;
    const file = new File(Paths.document, FILE_NAME);
    let previous = '';
    try {
      if (file.exists) previous = file.textSync();
    } catch {
      previous = '';
    }
    const entries = [entry, ...previous.split('\n\n---\n\n').filter(Boolean)].slice(0, MAX_ENTRIES);
    file.write(entries.join('\n\n---\n\n'));
  } catch {
    /* never let the logger itself throw */
  }
}

/** Written by the native crash handler (CrashGuard.kt) when the process died with an uncaught exception. */
const NATIVE_CRASH_DIR = 'crash';
const NATIVE_CRASH_FILE = 'last-crash.txt';

/** Both logs: the native crash report of the last crash (if any), then the JavaScript errors. */
export async function readErrorLog(): Promise<string> {
  const parts: string[] = [];
  try {
    const native = new File(Paths.document, NATIVE_CRASH_DIR, NATIVE_CRASH_FILE);
    if (native.exists) parts.push(`The app closed unexpectedly (native crash report)\n${await native.text()}`);
  } catch {
    /* ignore */
  }
  try {
    const file = new File(Paths.document, FILE_NAME);
    if (file.exists) parts.push(await file.text());
  } catch {
    /* ignore */
  }
  return parts.join('\n\n---\n\n');
}

export function clearErrorLog(): void {
  for (const file of [new File(Paths.document, FILE_NAME), new File(Paths.document, NATIVE_CRASH_DIR, NATIVE_CRASH_FILE)]) {
    try {
      if (file.exists) file.delete();
    } catch {
      /* ignore */
    }
  }
}

export function installCrashLogger(): void {
  if (installed) return;
  installed = true;
  const utils = (globalThis as { ErrorUtils?: { getGlobalHandler?: () => unknown; setGlobalHandler?: (h: (e: unknown, fatal?: boolean) => void) => void } }).ErrorUtils;
  if (!utils?.setGlobalHandler) return;
  const previous = utils.getGlobalHandler?.() as ((e: unknown, fatal?: boolean) => void) | undefined;

  utils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    recordError(error, isFatal ? 'fatal' : 'error');
    if (__DEV__ && previous) {
      previous(error, isFatal);
      return;
    }
    if (alertOpen) return;
    alertOpen = true;
    const message = error instanceof Error ? error.message : String(error);
    Alert.alert(
      'Something went wrong',
      `${message}\n\nThe app kept running. Details are in Settings → About → Last error.`,
      [{ text: 'OK', onPress: () => { alertOpen = false; } }],
      { cancelable: true, onDismiss: () => { alertOpen = false; } },
    );
  });
}
