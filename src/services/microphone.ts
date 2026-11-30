import { AudioModule, setAudioModeAsync } from 'expo-audio';
import { Alert, Linking } from 'react-native';

import { recordError } from '@/services/crashLog';
import { resumeLock, suspendLock } from '@/state/lockSuspension';

/**
 * Asks for the microphone before the recorder sheet opens, so the permission
 * dialog never competes with a modal for focus, and puts the audio session in
 * recording mode. Returns true when recording can start.
 */
export async function prepareMicrophone(): Promise<boolean> {
  suspendLock(90_000);
  try {
    let status = await AudioModule.getRecordingPermissionsAsync();
    if (!status.granted) {
      status = await AudioModule.requestRecordingPermissionsAsync();
    }
    if (!status.granted) {
      Alert.alert(
        'Microphone access needed',
        'Excerpts needs the microphone to record voice notes. Recordings never leave your phone.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open settings', onPress: () => Linking.openSettings().catch(() => undefined) },
        ],
      );
      return false;
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    return true;
  } catch (e) {
    recordError(e, 'microphone');
    Alert.alert('Microphone unavailable', e instanceof Error ? e.message : 'Could not start the microphone.');
    return false;
  } finally {
    resumeLock();
  }
}

export async function releaseMicrophone(): Promise<void> {
  try {
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  } catch {
    /* ignore */
  }
}
