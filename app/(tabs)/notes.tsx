import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { newBlock } from '@/components/editor/BlockEditor';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip, Segmented } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { OptionsSheet, type SheetOption } from '@/components/ui/OptionsSheet';
import { Screen } from '@/components/ui/Screen';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { listJournalTimeline } from '@/db/repositories/journal';
import {
  countAttachmentsPerNote,
  countNotesPerFolder,
  createFolder,
  createNote,
  deleteFolder,
  deleteNote,
  listFolders,
  listNoteAttachments,
  listNotes,
  moveNote,
  updateFolder,
  type NotesFilter,
} from '@/db/repositories/notes';
import { useAsyncData } from '@/hooks/useAsyncData';
import { hapticWarning } from '@/services/haptics';
import { deleteMediaFiles } from '@/services/media';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { folderPalette } from '@/theme/tokens';
import type { Folder, Note } from '@/types';
import { formatDayLabel, relativeDayLabel } from '@/utils/dates';
import { truncate } from '@/utils/format';

type Tab = 'notes' | 'journal';

export default function NotesScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { today, bumpData } = useApp();
  const [tab, setTab] = useState<Tab>('notes');
  const [filter, setFilter] = useState<NotesFilter>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [menuNote, setMenuNote] = useState<Note | null>(null);
  const [moveTarget, setMoveTarget] = useState<Note | null>(null);
  const [foldersOpen, setFoldersOpen] = useState(false);

  const { data } = useAsyncData(async () => {
    const [folders, notes, counts, attachments, timeline] = await Promise.all([
      listFolders(db),
      listNotes(db, filter, query),
      countNotesPerFolder(db),
      countAttachmentsPerNote(db),
      listJournalTimeline(db),
    ]);
    return { folders, notes, counts, attachments, timeline };
  }, [filter, query]);

  const folders = data?.folders ?? [];
  const notes = data?.notes ?? [];

  const newNote = async () => {
    const note = await createNote(db, { folder_id: filter.kind === 'folder' ? filter.id : null, blocks: [newBlock('body')] });
    bumpData();
    router.push(`/note/${note.id}`);
  };

  const confirmDeleteNote = (note: Note) => {
    hapticWarning();
    Alert.alert('Delete note?', 'The note and its recordings and photos will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const attachments = await listNoteAttachments(db, note.id);
          await deleteNote(db, note.id);
          deleteMediaFiles(attachments.map((a) => a.local_uri));
          bumpData();
        },
      },
    ]);
  };

  const noteMenu: SheetOption[] = menuNote
    ? [
        { key: 'open', label: 'Open', icon: 'edit-3', onPress: () => router.push(`/note/${menuNote.id}`) },
        { key: 'move', label: 'Move to folder', icon: 'folder', onPress: () => setMoveTarget(menuNote) },
        { key: 'delete', label: 'Delete note', icon: 'trash-2', destructive: true, onPress: () => confirmDeleteNote(menuNote) },
      ]
    : [];

  const filterKey = filter.kind === 'folder' ? `f-${filter.id}` : filter.kind;

  return (
    <Screen tabBarInset>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <Txt variant="display">{tab === 'notes' ? 'Notes' : 'Journal'}</Txt>
          <Txt variant="label" tone="secondary">
            {tab === 'notes' ? 'Rich text, voice clips and photos' : 'One entry a day, in words, voice and pictures'}
          </Txt>
        </View>
        {tab === 'notes' ? (
          <IconButton icon="plus" onPress={newNote} accessibilityLabel="New note" background={theme.colors.accent} color={theme.colors.onAccent} bordered={false} />
        ) : (
          <IconButton icon="plus" onPress={() => router.push(`/journal/${today}`)} accessibilityLabel="Today's journal" background={theme.colors.accent} color={theme.colors.onAccent} bordered={false} />
        )}
      </View>

      <Segmented
        options={[
          { key: 'notes', label: 'Notes' },
          { key: 'journal', label: 'Journal' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'notes' ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
            <Chip label={`All Notes${data ? ` · ${[...(data.counts.values())].reduce((a, b) => a + b, 0)}` : ''}`} selected={filter.kind === 'all'} onPress={() => setFilter({ kind: 'all' })} />
            <Chip label={`Uncategorized${data ? ` · ${data.counts.get(null) ?? 0}` : ''}`} selected={filter.kind === 'uncategorized'} onPress={() => setFilter({ kind: 'uncategorized' })} />
            {folders.map((f) => (
              <Chip key={f.id} label={`${f.name}${data ? ` · ${data.counts.get(f.id) ?? 0}` : ''}`} selected={filter.kind === 'folder' && filter.id === f.id} color={f.color} onPress={() => setFilter({ kind: 'folder', id: f.id })} />
            ))}
            <Chip label="Folders" icon="settings" onPress={() => setFoldersOpen(true)} />
          </ScrollView>

          <TextField value={query} onChangeText={setQuery} placeholder="Search notes" autoCapitalize="none" returnKeyType="search" />

          {notes.length === 0 ? (
            <EmptyState icon="edit-3" title={query ? 'No matches' : 'No notes here yet'} body={query ? 'Try a different word.' : 'Write with headings, lists and checklists, then add a voice clip right inside the note.'} actionLabel={query ? undefined : 'New note'} onAction={query ? undefined : newNote} />
          ) : (
            <View style={{ gap: 8 }} key={filterKey}>
              {notes.map((note) => {
                const folder = folders.find((f) => f.id === note.folder_id);
                const att = data?.attachments.get(note.id);
                return (
                  <Card key={note.id} padding={14} radius={theme.radius.cardSm} onPress={() => router.push(`/note/${note.id}`)} onLongPress={() => setMenuNote(note)}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      {folder ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: folder.color }} /> : null}
                      <Txt variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                        {note.title.trim() || truncate(note.plain_text_preview, 40) || 'Untitled note'}
                      </Txt>
                      {att?.audio ? <Feather name="mic" size={13} color={theme.colors.textTertiary} /> : null}
                      {att?.image ? <Feather name="image" size={13} color={theme.colors.textTertiary} /> : null}
                    </View>
                    {note.plain_text_preview ? (
                      <Txt variant="label" tone="secondary" numberOfLines={2} style={{ marginTop: 4 }}>
                        {note.plain_text_preview}
                      </Txt>
                    ) : null}
                    <Txt variant="caption" tone="tertiary" style={{ marginTop: 6 }}>
                      {relativeDayLabel(note.updated_at.slice(0, 10), today)}
                      {folder ? ` · ${folder.name}` : ''}
                    </Txt>
                  </Card>
                );
              })}
            </View>
          )}
        </>
      ) : (
        <>
          <Card variant="tint" onPress={() => router.push(`/journal/${today}`)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View>
                <Txt variant="micro" tone="secondary">
                  TODAY
                </Txt>
                <Txt variant="heading">{formatDayLabel(today)}</Txt>
              </View>
              <Button label={data?.timeline.some((e) => e.date === today) ? 'Continue' : 'Write'} size="sm" variant="navy" onPress={() => router.push(`/journal/${today}`)} />
            </View>
          </Card>
          {(data?.timeline ?? []).filter((e) => e.date !== today).length === 0 && !(data?.timeline ?? []).some((e) => e.date === today) ? (
            <EmptyState icon="book-open" title="Your timeline starts today" body="Write a few lines, record how the day felt, add a photo. Your three gratitudes appear here too." />
          ) : (
            <View style={{ gap: 8 }}>
              {(data?.timeline ?? []).map((entry) => (
                <Card key={entry.id} padding={14} radius={theme.radius.cardSm} onPress={() => router.push(`/journal/${entry.date}`)}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Txt variant="bodyStrong">{relativeDayLabel(entry.date, today)}</Txt>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                      {entry.audio_count > 0 ? <Feather name="mic" size={13} color={theme.colors.textTertiary} /> : null}
                      {entry.image_count > 0 ? <Feather name="image" size={13} color={theme.colors.textTertiary} /> : null}
                      {entry.has_gratitude ? <Feather name="star" size={13} color={theme.colors.warning} /> : null}
                    </View>
                  </View>
                  {entry.text_content.trim() ? (
                    <Txt variant="label" tone="secondary" numberOfLines={3} style={{ marginTop: 4 }}>
                      {entry.text_content.trim()}
                    </Txt>
                  ) : (
                    <Txt variant="caption" tone="tertiary" style={{ marginTop: 4 }}>
                      {entry.media_count} attachment{entry.media_count === 1 ? '' : 's'}
                    </Txt>
                  )}
                </Card>
              ))}
            </View>
          )}
        </>
      )}

      <OptionsSheet visible={!!menuNote} onClose={() => setMenuNote(null)} title={menuNote?.title || 'Note'} options={noteMenu} />
      <MoveNoteSheet note={moveTarget} folders={folders} onClose={() => setMoveTarget(null)} onMoved={() => bumpData()} />
      <FolderManagerSheet visible={foldersOpen} folders={folders} counts={data?.counts ?? new Map()} onClose={() => setFoldersOpen(false)} onChanged={() => bumpData()} />
    </Screen>
  );
}

function MoveNoteSheet({ note, folders, onClose, onMoved }: { note: Note | null; folders: Folder[]; onClose: () => void; onMoved: () => void }) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const move = async (folderId: number | null) => {
    if (!note) return;
    await moveNote(db, note.id, folderId);
    onMoved();
    onClose();
  };
  return (
    <Sheet visible={!!note} onClose={onClose} title="Move to folder">
      <View style={{ gap: 8 }}>
        <Pressable onPress={() => move(null)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: theme.radius.cardSm, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}>
          <Feather name="inbox" size={16} color={theme.colors.text} />
          <Txt variant="bodyStrong">Uncategorized</Txt>
        </Pressable>
        {folders.map((f) => (
          <Pressable key={f.id} onPress={() => move(f.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: theme.radius.cardSm, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: f.color }} />
            <Txt variant="bodyStrong">{f.name}</Txt>
          </Pressable>
        ))}
        {folders.length === 0 ? (
          <Txt variant="caption" tone="tertiary">
            Create folders from the “Folders” chip first.
          </Txt>
        ) : null}
      </View>
    </Sheet>
  );
}

function FolderManagerSheet({ visible, folders, counts, onClose, onChanged }: { visible: boolean; folders: Folder[]; counts: Map<number | null, number>; onClose: () => void; onChanged: () => void }) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(folderPalette[0]);
  const [editing, setEditing] = useState<Folder | null>(null);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (editing) await updateFolder(db, editing.id, { name: trimmed, color });
    else await createFolder(db, trimmed, color);
    setName('');
    setEditing(null);
    setColor(folderPalette[0]);
    onChanged();
  };

  const remove = (folder: Folder) => {
    hapticWarning();
    Alert.alert('Delete folder?', `Notes inside "${folder.name}" are kept and become Uncategorized.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteFolder(db, folder.id); onChanged(); } },
    ]);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Folders">
      <View style={{ gap: 10 }}>
        <TextField label={editing ? `Rename "${editing.name}"` : 'New folder'} value={name} onChangeText={setName} placeholder="Folder name" returnKeyType="done" onSubmitEditing={submit} />
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          {folderPalette.map((c) => (
            <Pressable key={c} onPress={() => setColor(c)} accessibilityRole="radio" accessibilityState={{ selected: color === c }} style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c, borderWidth: color === c ? 3 : 0, borderColor: theme.colors.text }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label={editing ? 'Save' : 'Create folder'} icon={editing ? 'check' : 'folder-plus'} onPress={submit} style={{ flex: 1 }} />
          {editing ? <Button label="Cancel" variant="ghost" onPress={() => { setEditing(null); setName(''); }} /> : null}
        </View>
      </View>
      <View style={{ gap: 8 }}>
        {folders.map((f) => (
          <View key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: theme.radius.cardSm, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: f.color }} />
            <Txt variant="bodyStrong" style={{ flex: 1 }}>
              {f.name}
            </Txt>
            <Txt variant="caption" tone="tertiary">
              {counts.get(f.id) ?? 0}
            </Txt>
            <IconButton icon="edit-2" size={34} onPress={() => { setEditing(f); setName(f.name); setColor(f.color); }} accessibilityLabel={`Rename ${f.name}`} />
            <IconButton icon="trash-2" size={34} onPress={() => remove(f)} accessibilityLabel={`Delete ${f.name}`} color={theme.colors.danger} />
          </View>
        ))}
        {folders.length === 0 ? (
          <Txt variant="caption" tone="tertiary">
            No folders yet. Notes without a folder live in Uncategorized.
          </Txt>
        ) : null}
      </View>
    </Sheet>
  );
}
