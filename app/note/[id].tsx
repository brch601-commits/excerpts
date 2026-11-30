import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BlockEditor, newBlock } from '@/components/editor/BlockEditor';
import { EditorToolbar } from '@/components/editor/EditorToolbar';
import { useEditorHistory } from '@/components/editor/useEditorHistory';
import { AudioClip } from '@/components/media/AudioClip';
import { AudioRecorderSheet } from '@/components/media/AudioRecorderSheet';
import { PhotoGrid } from '@/components/media/PhotoGrid';
import { Button, IconButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { OptionsSheet } from '@/components/ui/OptionsSheet';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { Txt } from '@/components/ui/Typography';
import {
  addNoteAttachment,
  checklistProgress,
  deleteNote,
  deleteNoteAttachment,
  getNote,
  listFolders,
  listNoteAttachments,
  moveNote,
  parseBlocks,
  saveNoteContent,
} from '@/db/repositories/notes';
import { hapticWarning } from '@/services/haptics';
import { deleteMediaFile, deleteMediaFiles } from '@/services/media';
import { prepareMicrophone } from '@/services/microphone';
import { choosePhotoSource } from '@/services/photos';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { Folder, NoteAttachment, NoteBlock, NoteBlockType, NoteKind } from '@/types';

export default function NoteEditorScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const db = useSQLiteContext();
  const { bumpData } = useApp();
  const { id } = useLocalSearchParams<{ id: string }>();
  const noteId = Number(id);

  const [loaded, setLoaded] = useState(false);
  const [kind, setKind] = useState<NoteKind>('note');
  const [title, setTitle] = useState('');
  const [folderId, setFolderId] = useState<number | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: string; nonce: number } | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [attachments, setAttachments] = useState<NoteAttachment[]>([]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const openRecorder = async () => {
    if (await prepareMicrophone()) setRecorderOpen(true);
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const history = useEditorHistory([newBlock('body')]);

  const dirty = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<{ title: string; blocks: NoteBlock[] }>({ title: '', blocks: [] });
  latest.current = { title, blocks: history.blocks };

  const reloadAttachments = useCallback(async () => {
    setAttachments(await listNoteAttachments(db, noteId));
  }, [db, noteId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [note, folderRows] = await Promise.all([getNote(db, noteId), listFolders(db)]);
      if (cancelled) return;
      if (!note) {
        router.back();
        return;
      }
      const blocks = parseBlocks(note.content_json);
      history.reset(blocks.length ? blocks : [newBlock(note.kind === 'checklist' ? 'check' : 'body')]);
      setKind(note.kind);
      setTitle(note.title);
      setFolderId(note.folder_id);
      setFolders(folderRows);
      await reloadAttachments();
      if (!cancelled) setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, noteId]);

  const persist = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    const { title: t, blocks } = latest.current;
    await saveNoteContent(db, noteId, t, blocks);
    bumpData();
  }, [db, noteId, bumpData]);

  const scheduleSave = useCallback(() => {
    dirty.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      persist().catch(() => undefined);
    }, 700);
  }, [persist]);

  // Save on unmount / when leaving the screen.
  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      persist().catch(() => undefined);
    };
  }, [persist]);

  const onBlocksChange = (next: NoteBlock[], coalesceKey: string | null) => {
    history.commit(next, coalesceKey);
    scheduleSave();
  };

  const focused = history.blocks.find((b) => b.id === focusedId) ?? history.blocks[history.blocks.length - 1] ?? null;

  const setType = (type: NoteBlockType) => {
    if (!focused) return;
    const nextType: NoteBlockType = (type === 'bullet' || type === 'check') && focused.type === type ? 'body' : type;
    onBlocksChange(
      history.blocks.map((b) => (b.id === focused.id ? { ...b, type: nextType, checked: nextType === 'check' ? b.checked ?? false : undefined } : b)),
      null,
    );
  };

  const toggleStyle = (key: 'bold' | 'italic') => {
    if (!focused) return;
    onBlocksChange(history.blocks.map((b) => (b.id === focused.id ? { ...b, [key]: !b[key] } : b)), null);
  };

  const undo = () => {
    history.undo();
    scheduleSave();
  };
  const redo = () => {
    history.redo();
    scheduleSave();
  };

  const isChecklist = kind === 'checklist';
  const progress = checklistProgress(history.blocks);

  const addChecklistItem = () => {
    const item = newBlock('check');
    onBlocksChange([...history.blocks, item], null);
    setFocusRequest({ id: item.id, nonce: Date.now() });
  };

  const clearCompleted = () => {
    const remaining = history.blocks.filter((b) => !(b.type === 'check' && b.checked));
    onBlocksChange(remaining.length ? remaining : [newBlock('check')], null);
  };

  const uncheckAll = () => {
    onBlocksChange(history.blocks.map((b) => (b.type === 'check' ? { ...b, checked: false } : b)), null);
  };

  const removeAttachment = (att: NoteAttachment) => {
    Alert.alert(att.type === 'audio' ? 'Delete recording?' : 'Delete photo?', 'This file will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteNoteAttachment(db, att.id);
          deleteMediaFile(att.local_uri);
          await reloadAttachments();
          bumpData();
        },
      },
    ]);
  };

  const confirmDeleteNote = () => {
    hapticWarning();
    Alert.alert(isChecklist ? 'Delete checklist?' : 'Delete note?', 'It and any recordings or photos in it will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          dirty.current = false;
          if (saveTimer.current) clearTimeout(saveTimer.current);
          const files = attachments.map((a) => a.local_uri);
          await deleteNote(db, noteId);
          deleteMediaFiles(files);
          bumpData();
          router.back();
        },
      },
    ]);
  };

  const folder = folders.find((f) => f.id === folderId) ?? null;
  const audio = attachments.filter((a) => a.type === 'audio');
  const photos = attachments.filter((a) => a.type === 'image');

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: theme.spacing.gutter, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton
          icon="arrow-left"
          onPress={async () => {
            await persist();
            router.back();
          }}
          accessibilityLabel="Back"
        />
        <Chip label={folder ? folder.name : 'Uncategorized'} icon="folder" color={folder?.color} selected={!!folder} onPress={() => setFolderPickerOpen(true)} />
        <IconButton icon="more-horizontal" onPress={() => setMenuOpen(true)} accessibilityLabel="Note options" />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: theme.spacing.gutter, paddingTop: 12, paddingBottom: 40, gap: 12 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <TextInput
            value={title}
            onChangeText={(t: string) => {
              setTitle(t);
              scheduleSave();
            }}
            placeholder={isChecklist ? 'Checklist title' : 'Title'}
            placeholderTextColor={theme.colors.textTertiary}
            style={{ fontSize: 28, fontWeight: '700', color: theme.colors.text, letterSpacing: -0.6, paddingVertical: 4 }}
            returnKeyType="next"
            maxLength={120}
          />
          {isChecklist ? (
            <View style={{ gap: 6 }}>
              <ProgressBar value={progress.total === 0 ? 0 : progress.done / progress.total} height={8} color={progress.total > 0 && progress.done === progress.total ? theme.colors.success : undefined} />
              <Txt variant="caption" tone={progress.total > 0 && progress.done === progress.total ? 'success' : 'tertiary'}>
                {progress.total === 0 ? 'Add your first item' : progress.done === progress.total ? `All ${progress.total} done` : `${progress.done} of ${progress.total} done`}
              </Txt>
            </View>
          ) : null}
          {loaded ? (
            <BlockEditor
              blocks={history.blocks}
              onChange={onBlocksChange}
              focusedId={focusedId}
              onFocusChange={setFocusedId}
              placeholder={isChecklist ? 'First item…' : 'Start writing…'}
              defaultBlockType={isChecklist ? 'check' : 'body'}
              focusRequest={focusRequest}
            />
          ) : null}
          {isChecklist && loaded ? <Button label="Add item" icon="plus" size="sm" variant="secondary" onPress={addChecklistItem} style={{ alignSelf: 'flex-start' }} /> : null}

          {audio.length > 0 ? (
            <View style={{ gap: 8, marginTop: 8 }}>
              <Txt variant="micro" tone="tertiary">
                VOICE CLIPS
              </Txt>
              {audio.map((a, i) => (
                <AudioClip key={a.id} relativePath={a.local_uri} durationSeconds={a.duration_seconds} title={`Recording ${i + 1}`} onDelete={() => removeAttachment(a)} />
              ))}
            </View>
          ) : null}
          {photos.length > 0 ? (
            <View style={{ gap: 8, marginTop: 8 }}>
              <Txt variant="micro" tone="tertiary">
                PHOTOS
              </Txt>
              <PhotoGrid photos={photos.map((p) => ({ id: p.id, relativePath: p.local_uri }))} onDelete={(p) => { const att = photos.find((x) => x.id === p.id); if (att) removeAttachment(att); }} />
            </View>
          ) : null}
        </ScrollView>

        <View style={{ paddingBottom: insets.bottom }}>
          <EditorToolbar
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            onUndo={undo}
            onRedo={redo}
            currentType={focused?.type ?? null}
            onSetType={setType}
            bold={!!focused?.bold}
            italic={!!focused?.italic}
            onToggleBold={() => toggleStyle('bold')}
            onToggleItalic={() => toggleStyle('italic')}
            onRecord={openRecorder}
            onPhoto={() =>
              choosePhotoSource(async (relativePath) => {
                await addNoteAttachment(db, { note_id: noteId, type: 'image', local_uri: relativePath, duration_seconds: null });
                await reloadAttachments();
                bumpData();
              })
            }
          />
        </View>
      </KeyboardAvoidingView>

      <AudioRecorderSheet
        visible={recorderOpen}
        onClose={() => setRecorderOpen(false)}
        onSaved={async (relativePath, duration) => {
          await addNoteAttachment(db, { note_id: noteId, type: 'audio', local_uri: relativePath, duration_seconds: duration });
          await reloadAttachments();
          bumpData();
        }}
      />
      <OptionsSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={isChecklist ? 'Checklist' : 'Note'}
        options={[
          ...(isChecklist
            ? [
                { key: 'clear', label: 'Clear completed items', icon: 'check-circle', disabled: progress.done === 0, onPress: clearCompleted },
                { key: 'uncheck', label: 'Uncheck everything', icon: 'square', disabled: progress.done === 0, onPress: uncheckAll },
              ]
            : []),
          { key: 'folder', label: 'Move to folder', icon: 'folder', onPress: () => setFolderPickerOpen(true) },
          { key: 'audio', label: 'Record voice clip', icon: 'mic', onPress: openRecorder },
          { key: 'delete', label: isChecklist ? 'Delete checklist' : 'Delete note', icon: 'trash-2', destructive: true, onPress: confirmDeleteNote },
        ]}
      />
      <OptionsSheet
        visible={folderPickerOpen}
        onClose={() => setFolderPickerOpen(false)}
        title="Move to folder"
        options={[
          { key: 'none', label: 'Uncategorized', icon: 'inbox', onPress: async () => { await moveNote(db, noteId, null); setFolderId(null); bumpData(); } },
          ...folders.map((f) => ({ key: `f-${f.id}`, label: f.name, icon: 'folder', onPress: async () => { await moveNote(db, noteId, f.id); setFolderId(f.id); bumpData(); } })),
        ]}
      />
    </View>
  );
}
