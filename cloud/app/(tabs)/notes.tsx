import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { ProgressRing } from '@/components/charts/ProgressRing';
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
  checklistProgress,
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
  parseBlocks,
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
import { formatClock, formatDayLabel, relativeDayLabel } from '@/utils/dates';
import { truncate } from '@/utils/format';

type Tab = 'notes' | 'checklists' | 'journal';

const TAB_COPY: Record<Tab, { title: string; subtitle: string }> = {
  notes: { title: 'Notes', subtitle: 'Rich text, voice clips and photos' },
  checklists: { title: 'Checklists', subtitle: 'Tick things off, one tap at a time' },
  journal: { title: 'Journal', subtitle: 'One entry a day, in words, voice and pictures' },
};

export default function NotesScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { today, bumpData } = useApp();
  const [tab, setTab] = useState<Tab>('notes');
  const [filter, setFilter] = useState<NotesFilter>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [checklistQuery, setChecklistQuery] = useState('');
  const [menuNote, setMenuNote] = useState<Note | null>(null);
  const [moveTarget, setMoveTarget] = useState<Note | null>(null);
  const [foldersOpen, setFoldersOpen] = useState(false);

  const { data } = useAsyncData(async () => {
    const [folders, notes, checklists, counts, attachments, timeline] = await Promise.all([
      listFolders(db),
      listNotes(db, filter, query, 'note'),
      listNotes(db, { kind: 'all' }, checklistQuery, 'checklist'),
      countNotesPerFolder(db),
      countAttachmentsPerNote(db),
      listJournalTimeline(db),
    ]);
    return { folders, notes, checklists, counts, attachments, timeline };
  }, [filter, query, checklistQuery]);

  const folders = data?.folders ?? [];
  const notes = data?.notes ?? [];
  const checklists = data?.checklists ?? [];

  const newNote = async () => {
    const note = await createNote(db, { folder_id: filter.kind === 'folder' ? filter.id : null, blocks: [newBlock('body')] });
    bumpData();
    router.push(`/note/${note.id}`);
  };

  const newChecklist = async () => {
    const note = await createNote(db, { folder_id: null, kind: 'checklist', blocks: [newBlock('check')] });
    bumpData();
    router.push(`/note/${note.id}`);
  };

  const confirmDeleteNote = (note: Note) => {
    hapticWarning();
    const label = note.kind === 'checklist' ? 'checklist' : 'note';
    Alert.alert(`Delete ${label}?`, `The ${label} and any recordings or photos in it will be removed from this phone.`, [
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
        { key: 'open', label: 'Open', icon: menuNote.kind === 'checklist' ? 'check-square' : 'edit-3', onPress: () => router.push(`/note/${menuNote.id}`) },
        { key: 'move', label: 'Move to folder', icon: 'folder', onPress: () => setMoveTarget(menuNote) },
        { key: 'delete', label: menuNote.kind === 'checklist' ? 'Delete checklist' : 'Delete note', icon: 'trash-2', destructive: true, onPress: () => confirmDeleteNote(menuNote) },
      ]
    : [];

  const filterKey = filter.kind === 'folder' ? `f-${filter.id}` : filter.kind;
  const headerAction = tab === 'notes' ? newNote : tab === 'checklists' ? newChecklist : () => router.push(`/journal/${today}`);

  return (
    <Screen tabBarInset>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Txt variant="display">{TAB_COPY[tab].title}</Txt>
          <Txt variant="label" tone="secondary">
            {TAB_COPY[tab].subtitle}
          </Txt>
        </View>
        <IconButton
          icon="plus"
          onPress={headerAction}
          accessibilityLabel={tab === 'notes' ? 'New note' : tab === 'checklists' ? 'New checklist' : "Today's journal"}
          background={theme.colors.accent}
          color={theme.colors.onAccent}
          bordered={false}
        />
      </View>

      <Segmented
        options={[
          { key: 'notes', label: 'Notes' },
          { key: 'checklists', label: 'Checklists' },
          { key: 'journal', label: 'Journal' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'notes' ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
            <Chip label={`All Notes${data ? ` · ${[...data.counts.values()].reduce((a, b) => a + b, 0)}` : ''}`} selected={filter.kind === 'all'} onPress={() => setFilter({ kind: 'all' })} />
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
      ) : null}

      {tab === 'checklists' ? (
        <>
          <TextField value={checklistQuery} onChangeText={setChecklistQuery} placeholder="Search checklists" autoCapitalize="none" returnKeyType="search" />
          {checklists.length === 0 ? (
            <EmptyState
              icon="check-square"
              title={checklistQuery ? 'No matches' : 'No checklists yet'}
              body={checklistQuery ? 'Try a different word.' : 'Shopping, packing, routines, anything with boxes to tick. Press Return to add the next item.'}
              actionLabel={checklistQuery ? undefined : 'New checklist'}
              onAction={checklistQuery ? undefined : newChecklist}
            />
          ) : (
            <View style={{ gap: 8 }}>
              {checklists.map((note) => {
                const progress = checklistProgress(parseBlocks(note.content_json));
                const folder = folders.find((f) => f.id === note.folder_id);
                const complete = progress.total > 0 && progress.done === progress.total;
                return (
                  <Card key={note.id} padding={14} radius={theme.radius.cardSm} onPress={() => router.push(`/note/${note.id}`)} onLongPress={() => setMenuNote(note)}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <ProgressRing
                        value={progress.total === 0 ? null : progress.done / progress.total}
                        size={44}
                        strokeWidth={4}
                        color={complete ? theme.colors.success : theme.colors.accent}
                        label={progress.total === 0 ? '—' : `${progress.done}/${progress.total}`}
                      />
                      <View style={{ flex: 1 }}>
                        <Txt variant="bodyStrong" numberOfLines={1}>
                          {note.title.trim() || 'Untitled checklist'}
                        </Txt>
                        <Txt variant="caption" tone={complete ? 'success' : 'tertiary'} numberOfLines={1}>
                          {progress.total === 0
                            ? 'No items yet'
                            : complete
                              ? 'All done'
                              : `${progress.total - progress.done} left · ${progress.open
                                  .slice(0, 3)
                                  .map((b) => b.text.trim() || '…')
                                  .join(', ')}`}
                        </Txt>
                        <Txt variant="caption" tone="tertiary" style={{ marginTop: 2 }}>
                          {relativeDayLabel(note.updated_at.slice(0, 10), today)}
                          {folder ? ` · ${folder.name}` : ''}
                        </Txt>
                      </View>
                      <Feather name="chevron-right" size={18} color={theme.colors.textTertiary} />
                    </View>
                  </Card>
                );
              })}
            </View>
          )}
          <Button label="New checklist" icon="plus" variant={checklists.length === 0 ? 'secondary' : 'primary'} fullWidth onPress={newChecklist} />
        </>
      ) : null}

      {tab === 'journal' ? (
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
          {(data?.timeline ?? []).length === 0 ? (
            <EmptyState icon="book-open" title="Your timeline starts today" body="Write a few lines, record how the day felt, add a photo. Your three gratitudes appear here too." />
          ) : (
            <View style={{ gap: 8 }}>
              {(data?.timeline ?? []).map((day) => (
                <Card key={day.date} padding={14} radius={theme.radius.cardSm} onPress={() => router.push(`/journal/${day.date}`)}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Txt variant="bodyStrong">{relativeDayLabel(day.date, today)}</Txt>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                      <Txt variant="caption" tone="tertiary">
                        {day.entry_count} {day.entry_count === 1 ? 'entry' : 'entries'} · last {formatClock(day.last_at)}
                      </Txt>
                      {day.audio_count > 0 ? <Feather name="mic" size={13} color={theme.colors.textTertiary} /> : null}
                      {day.image_count > 0 ? <Feather name="image" size={13} color={theme.colors.textTertiary} /> : null}
                      {day.video_count > 0 ? <Feather name="video" size={13} color={theme.colors.textTertiary} /> : null}
                      {day.has_gratitude ? <Feather name="star" size={13} color={theme.colors.warning} /> : null}
                    </View>
                  </View>
                  {day.first_text.trim() ? (
                    <Txt variant="label" tone="secondary" numberOfLines={3} style={{ marginTop: 4 }}>
                      {day.first_text.trim()}
                    </Txt>
                  ) : (
                    <Txt variant="caption" tone="tertiary" style={{ marginTop: 4 }}>
                      Voice and photo entries
                    </Txt>
                  )}
                </Card>
              ))}
            </View>
          )}
        </>
      ) : null}

      <OptionsSheet visible={!!menuNote} onClose={() => setMenuNote(null)} title={menuNote?.title || (menuNote?.kind === 'checklist' ? 'Checklist' : 'Note')} options={noteMenu} />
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
