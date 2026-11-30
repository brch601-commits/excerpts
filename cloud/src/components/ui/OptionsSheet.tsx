import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';

import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Typography';
import { hapticLight } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';

export interface SheetOption {
  key: string;
  label: string;
  icon: string;
  destructive?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

interface OptionsSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  options: SheetOption[];
}

/** Long-press context menu rendered as a bottom sheet. */
export function OptionsSheet({ visible, onClose, title, subtitle, options }: OptionsSheetProps) {
  const theme = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title={title} maxHeight={0.8}>
      {subtitle ? (
        <Txt variant="label" tone="secondary" style={{ marginTop: -8 }}>
          {subtitle}
        </Txt>
      ) : null}
      <View style={{ gap: 8 }}>
        {options.map((opt) => (
          <Pressable
            key={opt.key}
            disabled={opt.disabled}
            onPress={() => {
              hapticLight();
              onClose();
              setTimeout(opt.onPress, 120);
            }}
            accessibilityRole="button"
            style={({ pressed }: { pressed: boolean }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.cardSm,
              paddingVertical: 14,
              paddingHorizontal: 16,
              borderWidth: 1,
              borderColor: theme.colors.border,
              opacity: opt.disabled ? 0.4 : pressed ? 0.7 : 1,
            })}
          >
            <Feather name={opt.icon} size={18} color={opt.destructive ? theme.colors.danger : theme.colors.text} />
            <Txt variant="bodyStrong" tone={opt.destructive ? 'danger' : 'primary'}>
              {opt.label}
            </Txt>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}
