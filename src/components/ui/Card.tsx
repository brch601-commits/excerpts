import React from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

interface CardProps {
  children?: React.ReactNode;
  variant?: 'surface' | 'tint' | 'navy' | 'outline';
  padding?: number;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  onLongPress?: () => void;
  radius?: number;
}

/** Rounded surface matching the reference's 24px metric cards. */
export function Card({ children, variant = 'surface', padding, style, onPress, onLongPress, radius }: CardProps) {
  const theme = useTheme();
  const background =
    variant === 'tint'
      ? theme.colors.surfaceTint
      : variant === 'navy'
        ? theme.colors.navPill
        : variant === 'outline'
          ? 'transparent'
          : theme.colors.surface;
  const base: ViewStyle = {
    backgroundColor: background,
    borderRadius: radius ?? theme.radius.card,
    padding: padding ?? theme.spacing.cardPad,
    borderWidth: variant === 'outline' ? 1 : theme.scheme === 'dark' ? 1 : 0,
    borderColor: theme.colors.border,
    overflow: 'hidden',
  };
  if (onPress || onLongPress) {
    return (
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        style={({ pressed }: { pressed: boolean }) => [base, style, pressed ? { opacity: 0.85 } : null]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[base, style]}>{children}</View>;
}
