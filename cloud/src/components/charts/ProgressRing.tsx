import React from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';
import { clamp } from '@/utils/format';

interface ProgressRingProps {
  /** 0..1, or null for "no data" (renders an empty track). */
  value: number | null;
  size?: number;
  strokeWidth?: number;
  color?: string;
  trackColor?: string;
  label?: string;
  labelVariant?: 'micro' | 'caption' | 'label' | 'heading' | 'title';
  children?: React.ReactNode;
}

/** The 44px percentage ring on every metric card in the reference. */
export function ProgressRing({
  value,
  size = 44,
  strokeWidth = 3,
  color,
  trackColor,
  label,
  labelVariant = 'micro',
  children,
}: ProgressRingProps) {
  const theme = useTheme();
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const fraction = value === null ? 0 : clamp(value, 0, 1);
  const dashOffset = circumference * (1 - fraction);

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={trackColor ?? theme.colors.ringTrack}
          strokeWidth={strokeWidth}
          fill="none"
        />
        {fraction > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={color ?? theme.colors.accent}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={dashOffset}
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
          />
        ) : null}
      </Svg>
      {children ??
        (label !== undefined ? (
          <Txt variant={labelVariant} style={{ fontVariant: ['tabular-nums'] }}>
            {label}
          </Txt>
        ) : null)}
    </View>
  );
}
