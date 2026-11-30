import React from 'react';
import { View } from 'react-native';

import { Card } from '@/components/ui/Card';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';
import { formatMoney } from '@/utils/format';

interface BudgetMeterProps {
  budget: number | null;
  spent: number;
  currency: string;
  onEditBudget: () => void;
}

/** Daily Budget · Spent · Remaining / Over Budget with a progress bar. */
export function BudgetMeter({ budget, spent, currency, onEditBudget }: BudgetMeterProps) {
  const theme = useTheme();
  const remaining = budget === null ? null : budget - spent;
  const over = remaining !== null && remaining < 0;
  const ratio = budget && budget > 0 ? spent / budget : spent > 0 ? 1.01 : 0;

  return (
    <Card onPress={onEditBudget}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View>
          <Txt variant="label" tone="secondary">
            Daily budget
          </Txt>
          <Txt variant="metric" style={{ fontVariant: ['tabular-nums'] }}>
            {budget === null ? 'Not set' : formatMoney(budget, currency)}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt variant="label" tone="secondary">
            Spent today
          </Txt>
          <Txt variant="metric" tone={over ? 'danger' : 'primary'} style={{ fontVariant: ['tabular-nums'] }}>
            {formatMoney(spent, currency)}
          </Txt>
        </View>
      </View>
      <View style={{ marginTop: 14, gap: 8 }}>
        <ProgressBar value={budget === null ? 0 : ratio} height={12} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt variant="caption" tone={over ? 'danger' : 'success'}>
            {remaining === null ? 'Tap to set a budget for this day' : over ? `Over budget by ${formatMoney(-remaining, currency)}` : `${formatMoney(remaining, currency)} remaining`}
          </Txt>
          {budget !== null && budget > 0 ? (
            <Txt variant="caption" tone="tertiary">
              {Math.round(ratio * 100)}% used
            </Txt>
          ) : null}
        </View>
      </View>
      <View style={{ height: 0, borderColor: theme.colors.border }} />
    </Card>
  );
}
