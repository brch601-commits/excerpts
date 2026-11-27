import { Feather } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { hapticLight } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';

interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'navy';
  size?: 'sm' | 'md' | 'lg';
  icon?: string;
  iconRight?: string;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  fullWidth?: boolean;
  haptic?: boolean;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  iconRight,
  disabled,
  loading,
  style,
  fullWidth,
  haptic = true,
}: ButtonProps) {
  const theme = useTheme();
  const height = size === 'lg' ? 56 : size === 'sm' ? 38 : 48;
  const paddingHorizontal = size === 'lg' ? 24 : size === 'sm' ? 14 : 20;

  const background =
    variant === 'primary'
      ? theme.colors.accent
      : variant === 'secondary'
        ? theme.colors.chip
        : variant === 'danger'
          ? theme.colors.dangerSoft
          : variant === 'navy'
            ? theme.colors.navPill
            : 'transparent';
  const foreground =
    variant === 'primary'
      ? theme.colors.onAccent
      : variant === 'secondary'
        ? theme.colors.chipText
        : variant === 'danger'
          ? theme.colors.danger
          : variant === 'navy'
            ? theme.colors.navIcon
            : theme.colors.accent;

  const isDisabled = disabled || loading;

  return (
    <Pressable
      disabled={isDisabled}
      onPress={() => {
        if (haptic) hapticLight();
        onPress?.();
      }}
      style={({ pressed }: { pressed: boolean }) => [
        {
          height,
          paddingHorizontal,
          borderRadius: theme.radius.button,
          backgroundColor: background,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
          opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
          alignSelf: fullWidth ? 'stretch' : 'auto',
          borderWidth: variant === 'ghost' ? 1 : 0,
          borderColor: theme.colors.border,
        },
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {loading ? (
        <ActivityIndicator color={foreground} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Feather name={icon} size={size === 'sm' ? 15 : 18} color={foreground} /> : null}
          <Txt variant={size === 'sm' ? 'label' : 'bodyStrong'} tone="inherit" style={{ color: foreground }}>
            {label}
          </Txt>
          {iconRight ? <Feather name={iconRight} size={size === 'sm' ? 15 : 18} color={foreground} /> : null}
        </View>
      )}
    </Pressable>
  );
}

interface IconButtonProps {
  icon: string;
  onPress?: () => void;
  size?: number;
  color?: string;
  background?: string;
  bordered?: boolean;
  disabled?: boolean;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
}

/** The round 44px icon buttons from the reference header (bell, grid). */
export function IconButton({
  icon,
  onPress,
  size = 44,
  color,
  background,
  bordered = true,
  disabled,
  accessibilityLabel,
  style,
}: IconButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        hapticLight();
        onPress?.();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      style={({ pressed }: { pressed: boolean }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: background ?? theme.colors.surface,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: bordered ? 1 : 0,
          borderColor: theme.colors.border,
          opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
        },
        style,
      ]}
    >
      <Feather name={icon} size={Math.round(size * 0.42)} color={color ?? theme.colors.text} />
    </Pressable>
  );
}
