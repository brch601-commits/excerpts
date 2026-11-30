import { Feather } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, View, type LayoutChangeEvent } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { hapticLight } from '@/services/haptics';
import { resolveMediaUri } from '@/services/media';
import { useTheme } from '@/theme/ThemeProvider';
import { clamp, formatDuration } from '@/utils/format';

interface AudioClipProps {
  relativePath: string;
  durationSeconds?: number | null;
  title?: string;
  onDelete?: () => void;
}

/** Offline audio player with a draggable progress scrubber. */
export function AudioClip({ relativePath, durationSeconds, title, onDelete }: AudioClipProps) {
  const theme = useTheme();
  const uri = useMemo(() => resolveMediaUri(relativePath), [relativePath]);
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const [barWidth, setBarWidth] = useState(1);
  const [scrubFraction, setScrubFraction] = useState<number | null>(null);
  const barWidthRef = useRef(1);

  const duration = status.duration > 0 ? status.duration : durationSeconds ?? 0;
  const fraction = scrubFraction ?? (duration > 0 ? clamp(status.currentTime / duration, 0, 1) : 0);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e: { nativeEvent: { locationX: number } }) => {
          setScrubFraction(clamp(e.nativeEvent.locationX / barWidthRef.current, 0, 1));
        },
        onPanResponderMove: (e: { nativeEvent: { locationX: number } }) => {
          setScrubFraction(clamp(e.nativeEvent.locationX / barWidthRef.current, 0, 1));
        },
        onPanResponderRelease: (e: { nativeEvent: { locationX: number } }) => {
          const f = clamp(e.nativeEvent.locationX / barWidthRef.current, 0, 1);
          setScrubFraction(null);
          if (duration > 0) player.seekTo(f * duration).catch(() => undefined);
        },
        onPanResponderTerminate: () => setScrubFraction(null),
      }),
    [duration, player],
  );

  const toggle = () => {
    hapticLight();
    if (status.playing) {
      player.pause();
      return;
    }
    if (status.didJustFinish || (duration > 0 && status.currentTime >= duration - 0.05)) {
      player.seekTo(0).catch(() => undefined);
    }
    player.play();
  };

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.cardSm,
        padding: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? 'Pause' : 'Play'}
        style={({ pressed }: { pressed: boolean }) => ({
          width: 42,
          height: 42,
          borderRadius: 21,
          backgroundColor: theme.colors.accent,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Feather name={status.playing ? 'pause' : 'play'} size={18} color={theme.colors.onAccent} style={status.playing ? undefined : { marginLeft: 2 }} />
      </Pressable>
      <View style={{ flex: 1, gap: 6 }}>
        {title ? (
          <Txt variant="label" numberOfLines={1}>
            {title}
          </Txt>
        ) : null}
        <View
          {...pan.panHandlers}
          onLayout={(e: LayoutChangeEvent) => {
            barWidthRef.current = Math.max(1, e.nativeEvent.layout.width);
            setBarWidth(barWidthRef.current);
          }}
          accessibilityRole="adjustable"
          accessibilityLabel="Scrub"
          style={{ height: 24, justifyContent: 'center' }}
        >
          <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.ringTrack }}>
            <View style={{ width: `${fraction * 100}%`, height: 6, borderRadius: 3, backgroundColor: theme.colors.accent }} />
          </View>
          <View
            style={{
              pointerEvents: 'none',
              position: 'absolute',
              left: clamp(fraction * barWidth - 8, 0, Math.max(0, barWidth - 16)),
              width: 16,
              height: 16,
              borderRadius: 8,
              backgroundColor: theme.colors.surface,
              borderWidth: 2,
              borderColor: theme.colors.accent,
            }}
          />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt variant="caption" tone="tertiary" style={{ fontVariant: ['tabular-nums'] }}>
            {formatDuration(scrubFraction !== null ? scrubFraction * duration : status.currentTime)}
          </Txt>
          <Txt variant="caption" tone="tertiary" style={{ fontVariant: ['tabular-nums'] }}>
            {formatDuration(duration)}
          </Txt>
        </View>
      </View>
      {onDelete ? (
        <Pressable onPress={onDelete} hitSlop={8} accessibilityRole="button" accessibilityLabel="Delete recording">
          <Feather name="trash-2" size={16} color={theme.colors.textTertiary} />
        </Pressable>
      ) : null}
    </View>
  );
}
