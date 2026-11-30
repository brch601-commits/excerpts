import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { hapticLight } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';

export interface QuickAction {
  key: string;
  icon: string;
  label: string;
  onPress: () => void;
  primary?: boolean;
}

/** The four-up quick action row ("Create · Templates · Analytics · Share" in the reference). */
export function QuickActions({ actions }: { actions: QuickAction[] }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: theme.spacing.gridGap }}>
      {actions.map((a) => (
        <Pressable
          key={a.key}
          onPress={() => {
            hapticLight();
            a.onPress();
          }}
          accessibilityRole="button"
          accessibilityLabel={a.label}
          style={({ pressed }: { pressed: boolean }) => ({
            flex: 1,
            alignItems: 'center',
            paddingVertical: 14,
            borderRadius: theme.radius.cardSm,
            backgroundColor: a.primary ? theme.colors.chip : theme.colors.surface,
            borderWidth: a.primary || theme.scheme === 'dark' ? 0 : 1,
            borderColor: theme.colors.border,
            opacity: pressed ? 0.75 : 1,
            gap: 8,
          })}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: a.primary ? 'rgba(255,255,255,0.55)' : theme.colors.surfaceAlt,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Feather name={a.icon} size={16} color={a.primary ? theme.colors.chipText : theme.colors.text} />
          </View>
          <Txt variant="caption" tone="inherit" style={{ color: a.primary ? theme.colors.chipText : theme.colors.textSecondary }} numberOfLines={1}>
            {a.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}
