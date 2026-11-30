import { Feather } from '@expo/vector-icons';
import { useSQLiteContext } from 'expo-sqlite';
import { VideoView, useVideoPlayer } from 'expo-video';
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { mediaFileExists, resolveMediaUri } from '@/services/media';
import { getSupabase, isCloudConfigured } from '@/services/supabase';
import { useAccount } from '@/state/AccountProvider';
import { resumeLock, suspendLock } from '@/state/lockSuspension';
import { signedMediaUrl } from '@/sync/supabaseServer';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDuration } from '@/utils/format';

interface VideoTileProps {
  rowUuid: string | null;
  relativePath: string;
  durationSeconds: number | null;
  onDelete?: () => void;
}

type Where = 'local' | 'cloud' | 'pending' | 'missing';

/**
 * A journal video. While the file is still on the phone it plays from there;
 * once the cloud has it (and the local copy was let go) it streams from the
 * private bucket. "Pending upload" shows until the background sync sends it.
 */
export function VideoTile({ rowUuid, relativePath, durationSeconds, onDelete }: VideoTileProps) {
  const theme = useTheme();
  const db = useSQLiteContext();
  const { sync, isPremium } = useAccount();
  const [where, setWhere] = useState<Where>('pending');
  const [remotePath, setRemotePath] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const local = mediaFileExists(relativePath);
      const media = rowUuid
        ? await db.getFirstAsync<{ uploaded: number; remote_path: string }>("SELECT uploaded, remote_path FROM sync_media WHERE row_table = 'journal_media' AND row_uuid = ?", [rowUuid])
        : null;
      if (cancelled) return;
      setRemotePath(media?.uploaded ? media.remote_path : null);
      if (local) setWhere(media?.uploaded ? 'local' : 'pending');
      else if (media?.uploaded) setWhere('cloud');
      else setWhere('missing');
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [db, relativePath, rowUuid, sync.lastSyncAt]);

  const play = async () => {
    setError(null);
    if (mediaFileExists(relativePath)) {
      setSource(resolveMediaUri(relativePath));
      setOpen(true);
      return;
    }
    if (remotePath && isCloudConfigured()) {
      try {
        setSource(await signedMediaUrl(getSupabase(), remotePath));
        setOpen(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not reach the cloud.');
      }
      return;
    }
    setError('This video is not on this phone yet.');
  };

  const label =
    where === 'pending'
      ? isPremium
        ? sync.state === 'offline'
          ? 'Waiting for internet to upload'
          : 'Uploading in the background'
        : 'On this phone (Plus keeps it in the cloud)'
      : where === 'cloud'
        ? 'In the cloud · streams when played'
        : where === 'local'
          ? 'In the cloud · copy on this phone'
          : 'Not on this phone';

  return (
    <View style={{ gap: 6 }}>
      <Pressable
        onPress={play}
        accessibilityRole="button"
        accessibilityLabel="Play video"
        style={({ pressed }: { pressed: boolean }) => ({
          height: 150,
          borderRadius: 16,
          backgroundColor: theme.colors.navPill,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.85 : 1,
          overflow: 'hidden',
        })}
      >
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="play" size={24} color="#FFFFFF" />
        </View>
        <View style={{ position: 'absolute', left: 12, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Feather name={where === 'pending' ? 'upload-cloud' : where === 'cloud' ? 'cloud' : where === 'local' ? 'check-circle' : 'alert-circle'} size={13} color={where === 'pending' ? theme.colors.warning : 'rgba(255,255,255,0.8)'} />
          <Txt variant="caption" tone="inherit" style={{ color: 'rgba(255,255,255,0.85)' }}>
            {durationSeconds ? `${formatDuration(durationSeconds)} · ` : ''}
            {label}
          </Txt>
        </View>
        {onDelete ? (
          <Pressable onPress={onDelete} hitSlop={8} accessibilityRole="button" accessibilityLabel="Delete video" style={{ position: 'absolute', right: 10, top: 10, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="trash-2" size={14} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </Pressable>
      {error ? (
        <Txt variant="caption" tone="danger">
          {error}
        </Txt>
      ) : null}
      {open && source ? <VideoPlayerModal source={source} onClose={() => { setOpen(false); setSource(null); }} /> : null}
    </View>
  );
}

function VideoPlayerModal({ source, onClose }: { source: string; onClose: () => void }) {
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    p.play();
  });
  useEffect(() => {
    suspendLock(30 * 60_000);
    return () => {
      resumeLock();
      try {
        player.pause();
      } catch {
        /* released */
      }
    };
  }, [player]);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <VideoView player={player} style={{ flex: 1 }} allowsFullscreen allowsPictureInPicture={false} nativeControls />
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ position: 'absolute', right: 16, top: 48, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="x" size={20} color="#FFFFFF" />
        </Pressable>
      </View>
    </Modal>
  );
}
