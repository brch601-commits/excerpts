import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { hapticSelection } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';

interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: string;
  tone?: 'default' | 'danger' | 'success';
  small?: boolean;
  color?: string;
}

/** Pill chip like the "Monthly" selector in the reference header. */
export function Chip({ label, selected, onPress, icon, tone = 'default', small, color }: ChipProps) {
  const theme = useTheme();
  const bg = selected
    ? color ?? theme.colors.navPill
    : tone === 'danger'
      ? theme.colors.dangerSoft
      : tone === 'success'
        ? theme.colors.successSoft
        : theme.colors.surface;
  const fg = selected
    ? color
      ? '#FFFFFF'
      : theme.colors.navIcon
    : tone === 'danger'
      ? theme.colors.danger
      : tone === 'success'
        ? theme.colors.success
        : theme.colors.text;
  const inner = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: small ? 10 : 14,
        height: small ? 28 : 36,
        borderRadius: theme.radius.chip,
        backgroundColor: bg,
        borderWidth: selected || tone !== 'default' ? 0 : 1,
        borderColor: theme.colors.border,
      }}
    >
      {icon ? <Feather name={icon} size={small ? 12 : 14} color={fg} /> : null}
      <Txt variant={small ? 'micro' : 'label'} tone="inherit" style={{ color: fg }}>
        {label}
      </Txt>
    </View>
  );
  if (!onPress) return inner;
  return (
    <Pressable
      onPress={() => {
        hapticSelection();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      style={({ pressed }: { pressed: boolean }) => ({ opacity: pressed ? 0.7 : 1 })}
    >
      {inner}
    </Pressable>
  );
}

interface SegmentedProps<T extends string> {
  options: { key: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}

export function Segmented<T extends string>({ options, value, onChange }: SegmentedProps<T>) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.chip,
        padding: 4,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <Pressable
            key={opt.key}
            onPress={() => {
              if (!active) {
                hapticSelection();
                onChange(opt.key);
              }
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={{
              flex: 1,
              height: 32,
              borderRadius: theme.radius.chip - 4,
              backgroundColor: active ? theme.colors.navPill : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Txt variant="label" tone="inherit" style={{ color: active ? theme.colors.navIcon : theme.colors.textSecondary }}>
              {opt.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}
