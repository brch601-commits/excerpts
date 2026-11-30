import React from 'react';
import { View } from 'react-native';

import { ProgressRing } from '@/components/charts/ProgressRing';
import { Card } from '@/components/ui/Card';
import { IconTile } from '@/components/ui/IconTile';
import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';

interface MetricCardProps {
  icon: string;
  label: string;
  value: string;
  unit?: string;
  /** 0..1 ring fill; null draws an empty track. */
  ring: number | null;
  ringLabel: string;
  tint?: boolean;
  danger?: boolean;
  onPress?: () => void;
}

/**
 * One of the four reference metric cards: icon tile top-left, percentage ring
 * top-right, label, then a large value with a small unit suffix.
 */
export function MetricCard({ icon, label, value, unit, ring, ringLabel, tint, danger, onPress }: MetricCardProps) {
  const theme = useTheme();
  const ringColor = danger ? theme.colors.danger : tint ? theme.colors.ringDark : theme.colors.accent;
  const ringTrack = tint ? theme.colors.surfaceTintStrong : theme.colors.ringTrack;
  return (
    <Card variant={tint ? 'tint' : 'surface'} onPress={onPress} style={{ flex: 1, minHeight: 150, justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <IconTile name={icon} bordered={!tint} />
        <ProgressRing value={ring} label={ringLabel} color={ringColor} trackColor={ringTrack} />
      </View>
      <View style={{ marginTop: 18 }}>
        <Txt variant="label" tone="secondary" numberOfLines={1}>
          {label}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3, marginTop: 4 }}>
          <Txt variant="metric" tone={danger ? 'danger' : 'primary'} numberOfLines={1} style={{ flexShrink: 1, fontVariant: ['tabular-nums'] }}>
            {value}
          </Txt>
          {unit ? (
            <Txt variant="metricUnit" tone="secondary" numberOfLines={1}>
              {unit}
            </Txt>
          ) : null}
        </View>
      </View>
    </Card>
  );
}
