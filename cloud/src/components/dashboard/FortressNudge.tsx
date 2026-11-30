import { Feather } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';

import { Card } from '@/components/ui/Card';
import { Txt } from '@/components/ui/Typography';
import { describeDueMonth, monthTitle } from '@/services/fortress';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey } from '@/types';

interface FortressNudgeProps {
  month: string; // YYYY-MM
  today: DateKey;
  onPress: () => void;
}

/** Shown on Home around the turn of the month until that month's fortress is opened. */
export function FortressNudge({ month, today, onPress }: FortressNudgeProps) {
  const theme = useTheme();
  return (
    <Card variant="navy" onPress={onPress}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
          <Feather name="shield" size={20} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="heading" style={{ color: '#FFFFFF' }}>
            My Gratitude Fortress · {monthTitle(month)}
          </Txt>
          <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.72)' }}>
            {describeDueMonth(month, today)}. See everything you were grateful for, finished and built.
          </Txt>
        </View>
        <Feather name="chevron-right" size={18} color={theme.colors.navIcon} />
      </View>
    </Card>
  );
}
