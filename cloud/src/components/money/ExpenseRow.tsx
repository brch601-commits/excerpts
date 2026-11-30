import React from 'react';
import { Pressable, View } from 'react-native';

import { IconTile } from '@/components/ui/IconTile';
import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';
import type { Expense, ExpenseCategory } from '@/types';
import { formatClock } from '@/utils/dates';
import { formatMoney } from '@/utils/format';

export const CATEGORY_ICONS: Record<ExpenseCategory, string> = {
  Food: 'coffee',
  Transport: 'navigation',
  Utilities: 'zap',
  Personal: 'user',
  Health: 'heart',
  Shopping: 'shopping-bag',
  Other: 'tag',
};

interface ExpenseRowProps {
  expense: Expense;
  currency: string;
  onPress: () => void;
  onLongPress: () => void;
}

export function ExpenseRow({ expense, currency, onPress, onLongPress }: ExpenseRowProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`${expense.description || expense.category}, ${formatMoney(expense.amount, currency)}`}
      style={({ pressed }: { pressed: boolean }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.cardSm,
        padding: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <IconTile name={CATEGORY_ICONS[expense.category] ?? 'tag'} size={40} iconSize={16} background={theme.colors.surfaceAlt} bordered={false} />
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong" numberOfLines={1}>
          {expense.description || expense.category}
        </Txt>
        <Txt variant="caption" tone="tertiary">
          {expense.category} · {formatClock(expense.created_at)}
        </Txt>
      </View>
      <Txt variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
        {formatMoney(expense.amount, currency)}
      </Txt>
    </Pressable>
  );
}
