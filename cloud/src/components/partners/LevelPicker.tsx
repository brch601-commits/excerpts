import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { LEVELS, type PartnerLevel } from '@/services/partners';
import { useTheme } from '@/theme/ThemeProvider';

interface LevelPickerProps {
  value: PartnerLevel;
  onChange: (level: PartnerLevel) => void;
  /** Hide level 4 when the other side cannot have a joint list (e.g. invites only). */
  max?: PartnerLevel;
}

/** The four privilege levels as a radio list. */
export function LevelPicker({ value, onChange, max = 4 }: LevelPickerProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {LEVELS.filter((l) => l.level <= max).map((l) => {
        const on = value === l.level;
        return (
          <Pressable
            key={l.level}
            onPress={() => onChange(l.level)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={({ pressed }: { pressed: boolean }) => ({
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 12,
              padding: 12,
              borderRadius: 16,
              backgroundColor: on ? theme.colors.surfaceTint : theme.colors.surfaceAlt,
              borderWidth: 1.5,
              borderColor: on ? theme.colors.accent : 'transparent',
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: on ? theme.colors.accent : theme.colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: on ? 0 : 1.5, borderColor: theme.colors.border }}>
              {on ? <Feather name="check" size={14} color={theme.colors.onAccent} /> : <Txt variant="micro" tone="tertiary">{l.level}</Txt>}
            </View>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">
                {l.level}. {l.title}
                <Txt variant="caption" tone="accent">
                  {'  '}
                  {l.role}
                </Txt>
              </Txt>
              <Txt variant="caption" tone="secondary">
                {l.detail}
              </Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
