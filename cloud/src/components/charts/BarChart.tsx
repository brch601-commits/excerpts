import React, { useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';

export interface BarDatum {
  label: string;
  /** Primary (bottom) value. */
  value: number;
  /** Optional stacked value drawn above `value` (e.g. overtime). */
  stacked?: number;
  highlight?: boolean;
}

interface BarChartProps {
  data: BarDatum[];
  height?: number;
  /** Fixed scale maximum (defaults to the data maximum). */
  max?: number;
  color?: string;
  stackedColor?: string;
  formatValue?: (v: number) => string;
  showValues?: boolean;
  emptyLabel?: string;
}

/** Offline SVG bar chart (optionally stacked) sized to its container. */
export function BarChart({
  data,
  height = 160,
  max,
  color,
  stackedColor,
  formatValue,
  showValues = false,
  emptyLabel = 'No data yet',
}: BarChartProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const total = data.reduce((acc, d) => acc + d.value + (d.stacked ?? 0), 0);
  const scaleMax = Math.max(max ?? 0, ...data.map((d) => d.value + (d.stacked ?? 0)), 1);
  const padTop = showValues ? 18 : 8;
  const padBottom = 22;
  const chartH = height - padTop - padBottom;
  const n = Math.max(1, data.length);
  const slot = width / n;
  const barW = Math.max(6, Math.min(28, slot * 0.55));

  return (
    <View onLayout={onLayout} style={{ height, width: '100%' }}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <Line
              key={f}
              x1={0}
              x2={width}
              y1={padTop + chartH * (1 - f)}
              y2={padTop + chartH * (1 - f)}
              stroke={theme.colors.border}
              strokeWidth={1}
            />
          ))}
          {data.map((d, i) => {
            const x = slot * i + (slot - barW) / 2;
            const hBase = (d.value / scaleMax) * chartH;
            const hStack = ((d.stacked ?? 0) / scaleMax) * chartH;
            const yBase = padTop + chartH - hBase;
            const yStack = yBase - hStack;
            const fill = d.highlight ? theme.colors.navPill : color ?? theme.colors.accent;
            return (
              <React.Fragment key={`${d.label}-${i}`}>
                {hBase > 0 ? <Rect x={x} y={yBase} width={barW} height={hBase} rx={barW / 3} fill={fill} /> : null}
                {hStack > 0 ? (
                  <Rect x={x} y={yStack} width={barW} height={hStack} rx={barW / 3} fill={stackedColor ?? theme.colors.danger} />
                ) : null}
                {hBase <= 0 && hStack <= 0 ? (
                  <Rect x={x} y={padTop + chartH - 3} width={barW} height={3} rx={1.5} fill={theme.colors.ringTrack} />
                ) : null}
                <SvgText
                  x={x + barW / 2}
                  y={height - 6}
                  fontSize={10}
                  fill={d.highlight ? theme.colors.text : theme.colors.textTertiary}
                  textAnchor="middle"
                >
                  {d.label}
                </SvgText>
                {showValues && d.value + (d.stacked ?? 0) > 0 ? (
                  <SvgText x={x + barW / 2} y={Math.max(10, yStack - 4)} fontSize={9} fill={theme.colors.textSecondary} textAnchor="middle">
                    {formatValue ? formatValue(d.value + (d.stacked ?? 0)) : `${Math.round(d.value + (d.stacked ?? 0))}`}
                  </SvgText>
                ) : null}
              </React.Fragment>
            );
          })}
        </Svg>
      ) : null}
      {width > 0 && total === 0 ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: padBottom, alignItems: 'center', justifyContent: 'center' }}>
          <Txt variant="caption" tone="tertiary">
            {emptyLabel}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}
