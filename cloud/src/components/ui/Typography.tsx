import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import type { typography } from '@/theme/tokens';

type Variant = keyof typeof typography;
type Tone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'danger' | 'success' | 'onAccent' | 'inherit';

interface TxtProps {
  children?: React.ReactNode;
  variant?: Variant;
  tone?: Tone;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  align?: 'left' | 'center' | 'right';
  selectable?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function Txt({
  children,
  variant = 'body',
  tone = 'primary',
  style,
  numberOfLines,
  align,
  selectable,
  onPress,
  testID,
}: TxtProps) {
  const theme = useTheme();
  const color =
    tone === 'inherit'
      ? undefined
      : tone === 'primary'
        ? theme.colors.text
        : tone === 'secondary'
          ? theme.colors.textSecondary
          : tone === 'tertiary'
            ? theme.colors.textTertiary
            : tone === 'accent'
              ? theme.colors.accent
              : tone === 'danger'
                ? theme.colors.danger
                : tone === 'success'
                  ? theme.colors.success
                  : theme.colors.onAccent;
  return (
    <Text
      style={[theme.typography[variant], color ? { color } : null, align ? { textAlign: align } : null, style]}
      numberOfLines={numberOfLines}
      selectable={selectable}
      onPress={onPress}
      testID={testID}
      maxFontSizeMultiplier={1.3}
    >
      {children}
    </Text>
  );
}
