import React, { useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';

import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';

export interface LinePoint {
  label: string;
  value: number | null; // null => gap (no data that day)
}

interface LineChartProps {
  data: LinePoint[];
  height?: number;
  max?: number;
  color?: string;
  /** Draw a dashed reference line at this value (e.g. the success threshold). */
  reference?: number;
  referenceColor?: string;
  emptyLabel?: string;
  labelEvery?: number;
}

/** Offline SVG trend line with gaps for untracked days. */
export function LineChart({
  data,
  height = 160,
  max,
  color,
  reference,
  referenceColor,
  emptyLabel = 'No data yet',
  labelEvery,
}: LineChartProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const values = data.map((d) => d.value).filter((v): v is number => v !== null);
  const scaleMax = Math.max(max ?? 0, reference ?? 0, ...values, 1);
  const padTop = 10;
  const padBottom = 22;
  const padX = 8;
  const chartH = height - padTop - padBottom;
  const n = data.length;
  const stepX = n > 1 ? (width - padX * 2) / (n - 1) : 0;
  const every = labelEvery ?? Math.max(1, Math.ceil(n / 7));

  const xFor = (i: number) => padX + stepX * i;
  const yFor = (v: number) => padTop + chartH * (1 - v / scaleMax);

  // Build segments so gaps (null) break the line.
  const segments: string[] = [];
  let current: string[] = [];
  data.forEach((d, i) => {
    if (d.value === null) {
      if (current.length) segments.push(current.join(' '));
      current = [];
      return;
    }
    current.push(`${xFor(i)},${yFor(d.value)}`);
  });
  if (current.length) segments.push(current.join(' '));

  return (
    <View onLayout={onLayout} style={{ height, width: '100%' }}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {[0.5, 1].map((f) => (
            <Line key={f} x1={0} x2={width} y1={padTop + chartH * (1 - f)} y2={padTop + chartH * (1 - f)} stroke={theme.colors.border} strokeWidth={1} />
          ))}
          {reference !== undefined && reference > 0 ? (
            <Line
              x1={0}
              x2={width}
              y1={yFor(reference)}
              y2={yFor(reference)}
              stroke={referenceColor ?? theme.colors.success}
              strokeWidth={1.5}
              strokeDasharray="5 5"
            />
          ) : null}
          {segments.map((points, i) => (
            <Polyline key={i} points={points} fill="none" stroke={color ?? theme.colors.accent} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {data.map((d, i) =>
            d.value === null ? null : (
              <Circle key={i} cx={xFor(i)} cy={yFor(d.value)} r={3.5} fill={theme.colors.surface} stroke={color ?? theme.colors.accent} strokeWidth={2} />
            ),
          )}
          {data.map((d, i) =>
            i % every === 0 || i === n - 1 ? (
              <SvgText key={`l-${i}`} x={xFor(i)} y={height - 6} fontSize={10} fill={theme.colors.textTertiary} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
                {d.label}
              </SvgText>
            ) : null,
          )}
        </Svg>
      ) : null}
      {width > 0 && values.length === 0 ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: padBottom, alignItems: 'center', justifyContent: 'center' }}>
          <Txt variant="caption" tone="tertiary">
            {emptyLabel}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}
