import { useCallback, useMemo, useRef, useState } from 'react';

import type { NoteBlock } from '@/types';

interface HistoryState {
  past: NoteBlock[][];
  present: NoteBlock[];
  future: NoteBlock[][];
}

const MAX_HISTORY = 200;
const COALESCE_MS = 900;

/**
 * Undo / redo stack for the block editor.
 *
 * Keystrokes inside the same block within 900 ms are coalesced into one
 * history entry so Undo reverses a burst of typing instead of one character.
 * Structural edits (new block, format change, checkbox) always create an entry.
 */
export function useEditorHistory(initial: NoteBlock[]) {
  const [state, setState] = useState<HistoryState>({ past: [], present: initial, future: [] });
  const lastCommit = useRef<{ at: number; key: string | null }>({ at: 0, key: null });

  const commit = useCallback((next: NoteBlock[], coalesceKey: string | null = null) => {
    const now = Date.now();
    const coalesce =
      coalesceKey !== null && lastCommit.current.key === coalesceKey && now - lastCommit.current.at < COALESCE_MS;
    lastCommit.current = { at: now, key: coalesceKey };
    setState((prev) => {
      if (coalesce) {
        return { past: prev.past, present: next, future: [] };
      }
      const past = [...prev.past, prev.present];
      if (past.length > MAX_HISTORY) past.shift();
      return { past, present: next, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    lastCommit.current = { at: 0, key: null };
    setState((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return { past: prev.past.slice(0, -1), present: previous, future: [prev.present, ...prev.future] };
    });
  }, []);

  const redo = useCallback(() => {
    lastCommit.current = { at: 0, key: null };
    setState((prev) => {
      if (prev.future.length === 0) return prev;
      const [next, ...rest] = prev.future;
      return { past: [...prev.past, prev.present], present: next, future: rest };
    });
  }, []);

  const reset = useCallback((blocks: NoteBlock[]) => {
    lastCommit.current = { at: 0, key: null };
    setState({ past: [], present: blocks, future: [] });
  }, []);

  return useMemo(
    () => ({
      blocks: state.present,
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      commit,
      undo,
      redo,
      reset,
    }),
    [state, commit, undo, redo, reset],
  );
}
