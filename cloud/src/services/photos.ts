import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

import { importImage, importVideo } from '@/services/media';
import { resumeLock, suspendLock } from '@/state/lockSuspension';

export type PhotoSource = 'camera' | 'library';

/**
 * Captures or picks a photo and copies it into app-private storage.
 * Returns the stored relative path, or null when cancelled / denied.
 */
export async function pickPhoto(source: PhotoSource): Promise<string | null> {
  // The system picker / camera is a separate Android activity.
  suspendLock(5 * 60_000);
  try {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera access needed', 'Allow camera access in your phone settings to take photos.');
        return null;
      }
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: false })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, allowsMultipleSelection: false });
    if (result.canceled || !result.assets || result.assets.length === 0) return null;
    const asset = result.assets[0];
    return await importImage(asset.uri);
  } catch (e) {
    Alert.alert('Could not add photo', e instanceof Error ? e.message : 'Unknown error');
    return null;
  } finally {
    resumeLock();
  }
}

/** Presents the camera / gallery choice and resolves to the stored path. */
export function choosePhotoSource(onPicked: (relativePath: string) => void): void {
  Alert.alert('Add a photo', 'Photos are copied into Excerpts and never leave your phone.', [
    { text: 'Take photo', onPress: () => pickPhoto('camera').then((p) => p && onPicked(p)) },
    { text: 'Choose from gallery', onPress: () => pickPhoto('library').then((p) => p && onPicked(p)) },
    { text: 'Cancel', style: 'cancel' },
  ]);
}

/** The journal video: recorded now or picked from the gallery. Up to 3 minutes. */
export async function pickVideo(source: PhotoSource): Promise<{ relativePath: string; durationSeconds: number | null } | null> {
  suspendLock(10 * 60_000);
  try {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera access needed', 'Allow camera access in your phone settings to record videos.');
        return null;
      }
    }
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 180, videoQuality: 1 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], allowsMultipleSelection: false });
    if (result.canceled || !result.assets || result.assets.length === 0) return null;
    const asset = result.assets[0];
    const relativePath = await importVideo(asset.uri);
    const durationSeconds = typeof asset.duration === 'number' && asset.duration > 0 ? Math.round(asset.duration / 1000) : null;
    return { relativePath, durationSeconds };
  } catch (e) {
    Alert.alert('Could not add video', e instanceof Error ? e.message : 'Unknown error');
    return null;
  } finally {
    resumeLock();
  }
}

export function chooseVideoSource(onPicked: (relativePath: string, durationSeconds: number | null) => void): void {
  Alert.alert('Add a video', 'The clip is saved to your entry right away, held on this phone and uploaded in the background when you are online.', [
    { text: 'Record video', onPress: () => pickVideo('camera').then((v) => v && onPicked(v.relativePath, v.durationSeconds)) },
    { text: 'Choose from gallery', onPress: () => pickVideo('library').then((v) => v && onPicked(v.relativePath, v.durationSeconds)) },
    { text: 'Cancel', style: 'cancel' },
  ]);
}
