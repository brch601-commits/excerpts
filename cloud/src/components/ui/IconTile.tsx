import { Feather } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

export type FeatherName = string;

interface IconTileProps {
  name: FeatherName;
  size?: number;
  iconSize?: number;
  color?: string;
  background?: string;
  bordered?: boolean;
}

/** The 44px white circle with a thin line icon used on every metric card. */
export function IconTile({ name, size = 44, iconSize = 18, color, background, bordered = true }: IconTileProps) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: background ?? theme.colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: bordered ? 1 : 0,
        borderColor: theme.colors.border,
      }}
    >
      <Feather name={name} size={iconSize} color={color ?? theme.colors.text} />
    </View>
  );
}
