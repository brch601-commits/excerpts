import React from 'react';
import { View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { clamp } from '@/utils/format';

interface ProgressBarProps {
  /** 0..1 (values above 1 render full + red). */
  value: number;
  height?: number;
  color?: string;
  trackColor?: string;
  overColor?: string;
}

export function ProgressBar({ value, height = 10, color, trackColor, overColor }: ProgressBarProps) {
  const theme = useTheme();
  const over = value > 1;
  const width = `${Math.round(clamp(value, 0, 1) * 100)}%`;
  return (
    <View
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: trackColor ?? theme.colors.ringTrack,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          width,
          height: '100%',
          borderRadius: height / 2,
          backgroundColor: over ? overColor ?? theme.colors.danger : color ?? theme.colors.accent,
        }}
      />
    </View>
  );
}
