import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Image, Modal, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/ui/Button';
import { resolveMediaUri } from '@/services/media';
import { useTheme } from '@/theme/ThemeProvider';

export interface PhotoItem {
  id: number;
  relativePath: string;
}

interface PhotoGridProps {
  photos: PhotoItem[];
  onDelete?: (photo: PhotoItem) => void;
}

/** Thumbnail grid with a full-screen viewer. All images are local files. */
export function PhotoGrid({ photos, onDelete }: PhotoGridProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState<PhotoItem | null>(null);
  const thumb = Math.floor((width - theme.spacing.gutter * 2 - 16) / 3);

  if (photos.length === 0) return null;

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {photos.map((photo) => (
        <Pressable key={photo.id} onPress={() => setOpen(photo)} accessibilityRole="imagebutton" accessibilityLabel="Open photo">
          <Image source={{ uri: resolveMediaUri(photo.relativePath) }} style={{ width: thumb, height: thumb, borderRadius: 16, backgroundColor: theme.colors.surfaceAlt }} />
        </Pressable>
      ))}
      <Modal visible={!!open} transparent={false} animationType="fade" onRequestClose={() => setOpen(null)}>
        <View style={{ flex: 1, backgroundColor: '#000000' }}>
          {open ? <Image source={{ uri: resolveMediaUri(open.relativePath) }} style={{ flex: 1 }} resizeMode="contain" /> : null}
          <View style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' }}>
            <IconButton icon="x" onPress={() => setOpen(null)} accessibilityLabel="Close" background="rgba(255,255,255,0.15)" color="#FFFFFF" bordered={false} />
            {onDelete && open ? (
              <Pressable
                onPress={() => {
                  const target = open;
                  setOpen(null);
                  onDelete(target);
                }}
                accessibilityRole="button"
                accessibilityLabel="Delete photo"
                style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}
              >
                <Feather name="trash-2" size={18} color="#FFFFFF" />
              </Pressable>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}
