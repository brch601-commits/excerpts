import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

interface BrandMarkProps {
  size?: number;
  tone?: 'accent' | 'navy' | 'onDark';
}

/**
 * Original Excerpts mark: three excerpt lines with an opening quotation dot,
 * drawn with the reference's purple on a soft tile.
 */
export function BrandMark({ size = 72, tone = 'accent' }: BrandMarkProps) {
  const theme = useTheme();
  const bg = tone === 'onDark' ? 'rgba(255,255,255,0.12)' : tone === 'navy' ? theme.colors.navPill : theme.colors.surfaceTint;
  const fg = tone === 'onDark' ? '#FFFFFF' : tone === 'navy' ? theme.colors.navActiveBg : theme.colors.accent;
  const s = 100;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox={`0 0 ${s} ${s}`}>
        <Rect x={0} y={0} width={s} height={s} rx={28} fill={bg} />
        <Circle cx={26} cy={30} r={7} fill={fg} />
        <Rect x={40} y={24} width={36} height={12} rx={6} fill={fg} />
        <Rect x={24} y={46} width={52} height={12} rx={6} fill={fg} />
        <Rect x={24} y={68} width={34} height={12} rx={6} fill={fg} />
      </Svg>
    </View>
  );
}
