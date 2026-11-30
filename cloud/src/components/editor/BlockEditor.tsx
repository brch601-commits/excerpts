import { Feather } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef } from 'react';
import { Pressable, TextInput, View, type NativeSyntheticEvent, type TextInputKeyPressEventData } from 'react-native';

import { hapticSelection } from '@/services/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import type { NoteBlock, NoteBlockType } from '@/types';
import { uid } from '@/utils/ids';

export function newBlock(type: NoteBlockType = 'body', text = ''): NoteBlock {
  return { id: uid('b-'), type, text };
}

interface BlockEditorProps {
  blocks: NoteBlock[];
  /** `coalesceKey` is the block id for keystrokes, null for structural edits. */
  onChange: (next: NoteBlock[], coalesceKey: string | null) => void;
  focusedId: string | null;
  onFocusChange: (id: string | null) => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** Block type created when Return is pressed in a body block (checklists use 'check'). */
  defaultBlockType?: NoteBlockType;
  /** Set to a block id (plus a nonce) to move the keyboard focus there. */
  focusRequest?: { id: string; nonce: number } | null;
}

export function BlockEditor({
  blocks,
  onChange,
  focusedId,
  onFocusChange,
  placeholder = 'Start writing…',
  autoFocus,
  defaultBlockType = 'body',
  focusRequest,
}: BlockEditorProps) {
  const theme = useTheme();
  const refs = useRef<Map<string, { focus: () => void } | null>>(new Map());
  const pendingFocus = useRef<string | null>(null);

  useEffect(() => {
    if (!pendingFocus.current) return;
    const id = pendingFocus.current;
    pendingFocus.current = null;
    requestAnimationFrame(() => refs.current.get(id)?.focus());
  }, [blocks]);

  useEffect(() => {
    if (!focusRequest) return;
    requestAnimationFrame(() => refs.current.get(focusRequest.id)?.focus());
  }, [focusRequest]);

  const update = useCallback(
    (id: string, patch: Partial<NoteBlock>, coalesce: boolean) => {
      onChange(
        blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
        coalesce ? id : null,
      );
    },
    [blocks, onChange],
  );

  const handleText = (block: NoteBlock, text: string) => {
    const nl = text.indexOf('\n');
    if (nl === -1) {
      update(block.id, { text }, true);
      return;
    }
    // Return pressed: split the block. Lists continue as lists, headings become body.
    const before = text.slice(0, nl);
    const after = text.slice(nl + 1);
    const continueType: NoteBlockType =
      block.type === 'bullet' || block.type === 'check' ? block.type : block.type === 'body' ? defaultBlockType : 'body';
    if ((block.type === 'bullet' || block.type === 'check') && before.trim() === '' && after === '') {
      // Enter on an empty list item exits the list.
      update(block.id, { type: 'body', text: '', checked: undefined }, false);
      return;
    }
    const created = newBlock(continueType, after);
    const index = blocks.findIndex((b) => b.id === block.id);
    const next = [...blocks];
    next[index] = { ...block, text: before };
    next.splice(index + 1, 0, created);
    pendingFocus.current = created.id;
    onChange(next, null);
  };

  const handleKeyPress = (block: NoteBlock, e: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
    if (e.nativeEvent.key !== 'Backspace' || block.text !== '') return;
    const index = blocks.findIndex((b) => b.id === block.id);
    if (block.type !== 'body') {
      update(block.id, { type: 'body', checked: undefined }, false);
      return;
    }
    if (index === 0) return;
    const previous = blocks[index - 1];
    const next = blocks.filter((b) => b.id !== block.id);
    pendingFocus.current = previous.id;
    onChange(next, null);
  };

  const styleFor = (block: NoteBlock) => {
    const base = {
      color: theme.colors.text,
      fontWeight: block.bold ? ('700' as const) : undefined,
      fontStyle: block.italic ? ('italic' as const) : ('normal' as const),
      paddingVertical: 4,
      paddingHorizontal: 0,
      margin: 0,
    };
    switch (block.type) {
      case 'h1':
        return { ...base, fontSize: 26, lineHeight: 32, fontWeight: '700' as const };
      case 'h2':
        return { ...base, fontSize: 21, lineHeight: 27, fontWeight: '600' as const };
      case 'h3':
        return { ...base, fontSize: 17, lineHeight: 23, fontWeight: '600' as const };
      default:
        return { ...base, fontSize: 16, lineHeight: 24 };
    }
  };

  return (
    <View style={{ gap: 2 }}>
      {blocks.map((block, index) => (
        <View key={block.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
          {block.type === 'bullet' ? (
            <View style={{ width: 22, alignItems: 'center', paddingTop: 12 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.text }} />
            </View>
          ) : null}
          {block.type === 'check' ? (
            <Pressable
              onPress={() => {
                hapticSelection();
                update(block.id, { checked: !block.checked }, false);
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: !!block.checked }}
              hitSlop={8}
              style={{
                width: 22,
                height: 22,
                borderRadius: 7,
                marginTop: 6,
                borderWidth: 2,
                borderColor: block.checked ? theme.colors.accent : theme.colors.textTertiary,
                backgroundColor: block.checked ? theme.colors.accent : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {block.checked ? <Feather name="check" size={13} color={theme.colors.onAccent} /> : null}
            </Pressable>
          ) : null}
          <TextInput
            ref={(r: { focus: () => void } | null) => {
              refs.current.set(block.id, r);
            }}
            value={block.text}
            onChangeText={(t: string) => handleText(block, t)}
            onKeyPress={(e: NativeSyntheticEvent<TextInputKeyPressEventData>) => handleKeyPress(block, e)}
            onFocus={() => onFocusChange(block.id)}
            multiline
            submitBehavior="newline"
            autoFocus={autoFocus && index === 0 && blocks.length === 1}
            placeholder={index === 0 && blocks.length === 1 ? placeholder : block.type === 'h1' ? 'Heading' : block.type === 'check' ? 'Item' : ''}
            placeholderTextColor={theme.colors.textTertiary}
            scrollEnabled={false}
            style={[
              { flex: 1 },
              styleFor(block),
              block.type === 'check' && block.checked ? { textDecorationLine: 'line-through', color: theme.colors.textTertiary } : null,
              focusedId === block.id ? { backgroundColor: 'transparent' } : null,
            ]}
          />
        </View>
      ))}
    </View>
  );
}
