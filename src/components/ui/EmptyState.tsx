import { Feather } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';

interface EmptyStateProps {
  icon: string;
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}

export function EmptyState({ icon, title, body, actionLabel, onAction, compact }: EmptyStateProps) {
  const theme = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: compact ? 18 : 36, gap: 10 }}>
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: theme.colors.surfaceTint,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Feather name={icon} size={22} color={theme.colors.accentStrong} />
      </View>
      <Txt variant="heading" align="center">
        {title}
      </Txt>
      {body ? (
        <Txt variant="label" tone="secondary" align="center" style={{ maxWidth: 280 }}>
          {body}
        </Txt>
      ) : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} size="sm" variant="secondary" style={{ marginTop: 6 }} />
      ) : null}
    </View>
  );
}
