import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, TextInput, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { Txt } from '@/components/ui/Typography';
import { hapticSelection } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { allocationToSeconds } from '@/utils/format';

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

interface StepperProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  label: string;
  format?: (v: number) => string;
  wrap?: boolean;
}

export function Stepper({ value, min, max, step = 1, onChange, label, format = pad, wrap = true }: StepperProps) {
  const theme = useTheme();
  const bump = (delta: number) => {
    hapticSelection();
    let next = value + delta;
    if (next > max) next = wrap ? min : max;
    if (next < min) next = wrap ? max : min;
    onChange(next);
  };
  const arrow = (icon: string, delta: number, a11y: string) => (
    <Pressable
      onPress={() => bump(delta)}
      accessibilityLabel={a11y}
      hitSlop={8}
      style={({ pressed }: { pressed: boolean }) => ({
        width: 40,
        height: 36,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Feather name={icon} size={18} color={theme.colors.textSecondary} />
    </Pressable>
  );
  return (
    <View
      style={{
        alignItems: 'center',
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.cardSm,
        borderWidth: 1,
        borderColor: theme.colors.border,
        paddingVertical: 6,
        minWidth: 92,
      }}
    >
      {arrow('chevron-up', step, `Increase ${label}`)}
      <Txt variant="metric" style={{ fontVariant: ['tabular-nums'] }}>
        {format(value)}
      </Txt>
      <Txt variant="micro" tone="tertiary">
        {label}
      </Txt>
      {arrow('chevron-down', -step, `Decrease ${label}`)}
    </View>
  );
}

interface TimeAllocationPickerProps {
  seconds: number;
  onChange: (seconds: number) => void;
}

/** Hours + minutes allocation ("00:30", "01:15") with quick presets. */
export function TimeAllocationPicker({ seconds, onChange }: TimeAllocationPickerProps) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const presets = [15, 30, 45, 60, 90, 120];
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'center' }}>
        <Stepper value={hours} min={0} max={12} label="hours" onChange={(h) => onChange(allocationToSeconds(h, minutes))} />
        <Txt variant="metric" tone="tertiary">
          :
        </Txt>
        <Stepper
          value={minutes}
          min={0}
          max={55}
          step={5}
          label="minutes"
          onChange={(m) => onChange(allocationToSeconds(hours, m))}
        />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
        <Chip label="Stopwatch" small selected={seconds === 0} onPress={() => onChange(0)} icon="clock" />
        {presets.map((m) => (
          <Chip key={m} label={m >= 60 ? `${m / 60}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`} small selected={seconds === m * 60} onPress={() => onChange(m * 60)} />
        ))}
      </View>
    </View>
  );
}

interface ClockPickerProps {
  value: string; // "HH:MM" 24h
  onChange: (value: string) => void;
  /** Shown under the inputs, e.g. "Alarm at 7:45 PM". */
  caption?: (resolved: string) => string;
}

/**
 * Exact-time picker: type the hour and minute (to the minute), pick AM/PM.
 * Emits "HH:MM" in 24-hour time.
 */
export function ClockPicker({ value, onChange, caption }: ClockPickerProps) {
  const theme = useTheme();
  const [hStr, mStr] = value.split(':');
  const hour24 = Math.min(23, Math.max(0, parseInt(hStr ?? '21', 10) || 0));
  const minute = Math.min(59, Math.max(0, parseInt(mStr ?? '0', 10) || 0));
  const isPm = hour24 >= 12;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  const [hourText, setHourText] = React.useState(String(hour12));
  const [minuteText, setMinuteText] = React.useState(pad(minute));

  React.useEffect(() => {
    setHourText(String(hour12));
    setMinuteText(pad(minute));
  }, [hour12, minute]);

  const emit = (h12: number, m: number, pm: boolean) => {
    const safeH = Math.min(12, Math.max(1, h12));
    const safeM = Math.min(59, Math.max(0, m));
    const h24 = (safeH % 12) + (pm ? 12 : 0);
    onChange(`${pad(h24)}:${pad(safeM)}`);
  };

  const commitHour = () => {
    const n = parseInt(hourText, 10);
    if (Number.isFinite(n) && n >= 1 && n <= 12) emit(n, minute, isPm);
    else setHourText(String(hour12));
  };
  const commitMinute = () => {
    const n = parseInt(minuteText, 10);
    if (Number.isFinite(n) && n >= 0 && n <= 59) emit(hour12, n, isPm);
    else setMinuteText(pad(minute));
  };

  const inputStyle = {
    width: 72,
    height: 60,
    borderRadius: theme.radius.input,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    color: theme.colors.text,
    fontSize: 28,
    fontWeight: '600' as const,
    textAlign: 'center' as const,
  };

  const resolved = `${hour12}:${pad(minute)} ${isPm ? 'PM' : 'AM'}`;

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'center' }}>
        <View style={{ alignItems: 'center', gap: 4 }}>
          <TextInput
            value={hourText}
            onChangeText={(t: string) => setHourText(t.replace(/[^0-9]/g, '').slice(0, 2))}
            onBlur={commitHour}
            onSubmitEditing={commitHour}
            keyboardType="number-pad"
            maxLength={2}
            selectTextOnFocus
            accessibilityLabel="Hour"
            style={inputStyle}
          />
          <Txt variant="micro" tone="tertiary">
            hour
          </Txt>
        </View>
        <Txt variant="metric" tone="tertiary" style={{ marginBottom: 18 }}>
          :
        </Txt>
        <View style={{ alignItems: 'center', gap: 4 }}>
          <TextInput
            value={minuteText}
            onChangeText={(t: string) => setMinuteText(t.replace(/[^0-9]/g, '').slice(0, 2))}
            onBlur={commitMinute}
            onSubmitEditing={commitMinute}
            keyboardType="number-pad"
            maxLength={2}
            selectTextOnFocus
            accessibilityLabel="Minute"
            style={inputStyle}
          />
          <Txt variant="micro" tone="tertiary">
            minute
          </Txt>
        </View>
        <View style={{ gap: 6, marginBottom: 18 }}>
          <Chip label="AM" small selected={!isPm} onPress={() => emit(hour12, minute, false)} />
          <Chip label="PM" small selected={isPm} onPress={() => emit(hour12, minute, true)} />
        </View>
      </View>
      <Txt variant="label" tone="secondary" align="center">
        {caption ? caption(resolved) : resolved}
      </Txt>
    </View>
  );
}
