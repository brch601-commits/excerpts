import { Feather } from '@expo/vector-icons';
import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Txt } from '@/components/ui/Typography';
import { hapticSelection } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import type { NoteBlockType } from '@/types';

interface EditorToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  currentType: NoteBlockType | null;
  onSetType: (type: NoteBlockType) => void;
  bold: boolean;
  italic: boolean;
  onToggleBold: () => void;
  onToggleItalic: () => void;
  onRecord: () => void;
  onPhoto?: () => void;
}

const FORMATS: { type: NoteBlockType; label: string }[] = [
  { type: 'h1', label: 'H1' },
  { type: 'h2', label: 'H2' },
  { type: 'h3', label: 'H3' },
  { type: 'body', label: 'Body' },
];

/** Always-visible formatting bar: undo/redo, H1–Body, bold, italic, lists, mic. */
export function EditorToolbar({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  currentType,
  onSetType,
  bold,
  italic,
  onToggleBold,
  onToggleItalic,
  onRecord,
  onPhoto,
}: EditorToolbarProps) {
  const theme = useTheme();

  const button = (icon: string, onPress: () => void, opts?: { active?: boolean; disabled?: boolean; label: string }) => (
    <Pressable
      onPress={() => {
        hapticSelection();
        onPress();
      }}
      disabled={opts?.disabled}
      accessibilityRole="button"
      accessibilityLabel={opts?.label ?? icon}
      accessibilityState={{ selected: !!opts?.active, disabled: !!opts?.disabled }}
      hitSlop={4}
      style={({ pressed }: { pressed: boolean }) => ({
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: opts?.active ? theme.colors.navPill : 'transparent',
        opacity: opts?.disabled ? 0.3 : pressed ? 0.6 : 1,
      })}
    >
      <Feather name={icon} size={18} color={opts?.active ? theme.colors.navIcon : theme.colors.text} />
    </Pressable>
  );

  return (
    <View
      style={{
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
        backgroundColor: theme.colors.surface,
        paddingVertical: 6,
      }}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ paddingHorizontal: 12, gap: 4, alignItems: 'center' }}>
        {button('rotate-ccw', onUndo, { disabled: !canUndo, label: 'Undo' })}
        {button('rotate-cw', onRedo, { disabled: !canRedo, label: 'Redo' })}
        <View style={{ width: 1, height: 22, backgroundColor: theme.colors.border, marginHorizontal: 4 }} />
        {FORMATS.map((f) => {
          const active = currentType === f.type || (f.type === 'body' && (currentType === 'bullet' || currentType === 'check'));
          return (
            <Pressable
              key={f.type}
              onPress={() => {
                hapticSelection();
                onSetType(f.type);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Format ${f.label}`}
              accessibilityState={{ selected: active }}
              style={({ pressed }: { pressed: boolean }) => ({
                height: 34,
                paddingHorizontal: 12,
                borderRadius: 11,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active ? theme.colors.navPill : theme.colors.surfaceAlt,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Txt variant="micro" tone="inherit" style={{ color: active ? theme.colors.navIcon : theme.colors.text }}>
                {f.label}
              </Txt>
            </Pressable>
          );
        })}
        <View style={{ width: 1, height: 22, backgroundColor: theme.colors.border, marginHorizontal: 4 }} />
        {button('bold', onToggleBold, { active: bold, label: 'Bold' })}
        {button('italic', onToggleItalic, { active: italic, label: 'Italic' })}
        {button('list', () => onSetType('bullet'), { active: currentType === 'bullet', label: 'Bullet list' })}
        {button('check-square', () => onSetType('check'), { active: currentType === 'check', label: 'Checklist' })}
        <View style={{ width: 1, height: 22, backgroundColor: theme.colors.border, marginHorizontal: 4 }} />
        {button('mic', onRecord, { label: 'Record audio' })}
        {onPhoto ? button('image', onPhoto, { label: 'Add photo' }) : null}
      </ScrollView>
    </View>
  );
}
