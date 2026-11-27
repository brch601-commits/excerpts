import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

import { importImage } from '@/services/media';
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
