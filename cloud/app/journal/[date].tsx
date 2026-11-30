import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, TextInput, View } from 'react-native';

import { AudioClip } from '@/components/media/AudioClip';
import { VideoTile } from '@/components/media/VideoTile';
import { AudioRecorderSheet } from '@/components/media/AudioRecorderSheet';
import { PhotoGrid } from '@/components/media/PhotoGrid';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { OptionsSheet } from '@/components/ui/OptionsSheet';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { getGratitude } from '@/db/repositories/gratitude';
import {
  addEntry,
  addJournalMedia,
  deleteEntry,
  deleteJournalMedia,
  listEntriesForDate,
  listJournalMediaForDate,
  updateEntryText,
} from '@/db/repositories/journal';
import { hapticSuccess, hapticWarning } from '@/services/haptics';
import { deleteMediaFile, deleteMediaFiles } from '@/services/media';
import { prepareMicrophone } from '@/services/microphone';
import { choosePhotoSource, chooseVideoSource } from '@/services/photos';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DailyGratitude, DateKey, JournalEntry, JournalMedia } from '@/types';
import { addDays, formatClock, formatDayLong, isValidDateKey, relativeDayLabel } from '@/utils/dates';

export default function JournalDayScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { today, bumpData, dataVersion } = useApp();
  const params = useLocalSearchParams<{ date: string }>();
  const date: DateKey = params.date && isValidDateKey(params.date) ? params.date : today;

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [media, setMedia] = useState<Map<number, JournalMedia[]>>(new Map());
  const [gratitude, setGratitude] = useState<DailyGratitude | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [editText, setEditText] = useState('');
  const [menuEntry, setMenuEntry] = useState<JournalEntry | null>(null);
  const [recorderFor, setRecorderFor] = useState<number | null>(null);
  const openRecorder = async (target: number) => {
    if (await prepareMicrophone()) setRecorderFor(target);
  };

  const load = useCallback(async () => {
    const [rows, mediaMap, g] = await Promise.all([listEntriesForDate(db, date), listJournalMediaForDate(db, date), getGratitude(db, date)]);
    setEntries(rows);
    setMedia(mediaMap);
    setGratitude(g);
  }, [db, date]);

  useEffect(() => {
    load();
  }, [load, dataVersion]);

  const saveDraft = async () => {
    const text = draft.trim();
    if (!text) return;
    setSaving(true);
    try {
      await addEntry(db, date, text);
      setDraft('');
      hapticSuccess();
      bumpData();
      await load();
    } finally {
      setSaving(false);
    }
  };

  /** Media always belongs to an entry; attach to the given one or create a new entry from the draft. */
  const entryForMedia = async (entryId: number | null): Promise<number> => {
    if (entryId !== null) return entryId;
    const created = await addEntry(db, date, draft.trim());
    setDraft('');
    return created.id;
  };

  const attachAudio = async (entryId: number | null, relativePath: string, duration: number) => {
    const id = await entryForMedia(entryId);
    await addJournalMedia(db, { journal_entry_id: id, type: 'audio', local_uri: relativePath, duration_seconds: duration });
    bumpData();
    await load();
  };

  const attachPhoto = (entryId: number | null) => {
    choosePhotoSource(async (relativePath) => {
      const id = await entryForMedia(entryId);
      await addJournalMedia(db, { journal_entry_id: id, type: 'image', local_uri: relativePath, duration_seconds: null });
      bumpData();
      await load();
    });
  };

  const attachVideo = (entryId: number | null) => {
    chooseVideoSource(async (relativePath, durationSeconds) => {
      const id = await entryForMedia(entryId);
      await addJournalMedia(db, { journal_entry_id: id, type: 'video', local_uri: relativePath, duration_seconds: durationSeconds });
      bumpData();
      await load();
    });
  };

  const removeMedia = (item: JournalMedia) => {
    Alert.alert(item.type === 'audio' ? 'Delete recording?' : item.type === 'video' ? 'Delete video?' : 'Delete photo?', item.type === 'video' ? 'The video will be removed from this entry on every device.' : 'This file will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteJournalMedia(db, item.id);
          deleteMediaFile(item.local_uri);
          bumpData();
          await load();
        },
      },
    ]);
  };

  const confirmDeleteEntry = (entry: JournalEntry) => {
    hapticWarning();
    Alert.alert('Delete this entry?', 'Its text, recordings and photos will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const files = (media.get(entry.id) ?? []).map((m) => m.local_uri);
          await deleteEntry(db, entry.id);
          deleteMediaFiles(files);
          bumpData();
          await load();
        },
      },
    ]);
  };

  const saveEdit = async () => {
    if (!editing) return;
    await updateEntryText(db, editing.id, editText);
    setEditing(null);
    bumpData();
    await load();
  };

  const nav = async (delta: number) => {
    router.replace(`/journal/${addDays(date, delta)}`);
  };

  return (
    <Screen keyboard>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <IconButton icon="chevron-left" size={36} onPress={() => nav(-1)} accessibilityLabel="Previous day" />
          <IconButton icon="chevron-right" size={36} disabled={date >= today} onPress={() => nav(1)} accessibilityLabel="Next day" />
        </View>
      </View>

      <View>
        <Txt variant="micro" tone="secondary">
          JOURNAL · {relativeDayLabel(date, today).toUpperCase()}
        </Txt>
        <Txt variant="display">{formatDayLong(date)}</Txt>
        <Txt variant="label" tone="secondary">
          {entries.length === 0 ? 'No entries yet' : `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`}
        </Txt>
      </View>

      {entries.map((entry) => {
        const items = media.get(entry.id) ?? [];
        const audio = items.filter((m) => m.type === 'audio');
        const photos = items.filter((m) => m.type === 'image');
        const videos = items.filter((m) => m.type === 'video');
        const isEditing = editing?.id === entry.id;
        return (
          <Card key={entry.id} padding={14} onLongPress={() => setMenuEntry(entry)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Feather name="clock" size={12} color={theme.colors.textTertiary} />
                <Txt variant="micro" tone="tertiary">
                  {formatClock(entry.created_at)}
                  {entry.updated_at !== entry.created_at && entry.text_content ? ' · edited' : ''}
                </Txt>
              </View>
              <Pressable onPress={() => setMenuEntry(entry)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Entry options">
                <Feather name="more-horizontal" size={18} color={theme.colors.textTertiary} />
              </Pressable>
            </View>

            {isEditing ? (
              <View style={{ gap: 8 }}>
                <TextInput
                  value={editText}
                  onChangeText={setEditText}
                  multiline
                  autoFocus
                  placeholder="Write…"
                  placeholderTextColor={theme.colors.textTertiary}
                  style={{ minHeight: 80, fontSize: 16, lineHeight: 24, color: theme.colors.text, textAlignVertical: 'top', backgroundColor: theme.colors.inputBg, borderRadius: theme.radius.input, padding: 12 }}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button label="Save" icon="check" size="sm" onPress={saveEdit} />
                  <Button label="Cancel" size="sm" variant="ghost" onPress={() => setEditing(null)} />
                </View>
              </View>
            ) : entry.text_content ? (
              <Txt variant="body" style={{ lineHeight: 24 }}>
                {entry.text_content}
              </Txt>
            ) : (
              <Txt variant="caption" tone="tertiary">
                (no text)
              </Txt>
            )}

            {audio.length > 0 ? (
              <View style={{ gap: 8, marginTop: 10 }}>
                {audio.map((a, i) => (
                  <AudioClip key={a.id} relativePath={a.local_uri} durationSeconds={a.duration_seconds} title={`Recording ${i + 1}`} onDelete={() => removeMedia(a)} />
                ))}
              </View>
            ) : null}
            {photos.length > 0 ? (
              <View style={{ marginTop: 10 }}>
                <PhotoGrid photos={photos.map((p) => ({ id: p.id, relativePath: p.local_uri }))} onDelete={(p) => { const m = photos.find((x) => x.id === p.id); if (m) removeMedia(m); }} />
              </View>
            ) : null}
            {videos.length > 0 ? (
              <View style={{ gap: 8, marginTop: 10 }}>
                {videos.map((v) => (
                  <VideoTile key={v.id} rowUuid={v.uuid ?? null} relativePath={v.local_uri} durationSeconds={v.duration_seconds} onDelete={() => removeMedia(v)} />
                ))}
              </View>
            ) : null}

            {!isEditing ? (
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
                <IconButton icon="mic" size={34} onPress={() => openRecorder(entry.id)} accessibilityLabel="Add voice recording to this entry" />
                <IconButton icon="camera" size={34} onPress={() => attachPhoto(entry.id)} accessibilityLabel="Add photo to this entry" />
                <IconButton icon="video" size={34} onPress={() => attachVideo(entry.id)} accessibilityLabel="Add video to this entry" />
                <IconButton icon="edit-2" size={34} onPress={() => { setEditing(entry); setEditText(entry.text_content); }} accessibilityLabel="Edit entry" />
              </View>
            ) : null}
          </Card>
        );
      })}

      {/* Composer */}
      <Card variant="tint" padding={14}>
        <Txt variant="micro" tone="secondary" style={{ marginBottom: 6 }}>
          NEW ENTRY · {relativeDayLabel(date, today).toUpperCase()}
        </Txt>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          multiline
          placeholder={entries.length === 0 ? 'How did today go? What did you notice, learn, decide?' : 'Add another entry…'}
          placeholderTextColor={theme.colors.textTertiary}
          style={{ minHeight: 110, fontSize: 16, lineHeight: 24, color: theme.colors.text, textAlignVertical: 'top', backgroundColor: theme.scheme === 'dark' ? theme.colors.surfaceAlt : 'rgba(255,255,255,0.7)', borderRadius: theme.radius.input, padding: 12 }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
          <IconButton icon="mic" size={40} onPress={() => openRecorder(-1)} accessibilityLabel="Record voice entry" />
          <IconButton icon="camera" size={40} onPress={() => attachPhoto(null)} accessibilityLabel="Add photo entry" />
          <IconButton icon="video" size={40} onPress={() => attachVideo(null)} accessibilityLabel="Add video entry" />
          <View style={{ flex: 1 }} />
          <Button label="Save entry" icon="check" onPress={saveDraft} loading={saving} disabled={!draft.trim()} />
        </View>
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Feather name="star" size={14} color={theme.colors.accentStrong} />
          <Txt variant="micro" tone="secondary">
            THREE THINGS I'M GRATEFUL FOR
          </Txt>
        </View>
        {gratitude ? (
          <View style={{ gap: 6 }}>
            {[gratitude.item_1, gratitude.item_2, gratitude.item_3].map((item, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
                <Txt variant="bodyStrong" tone="accent">
                  {i + 1}.
                </Txt>
                <Txt variant="body" style={{ flex: 1 }}>
                  {item || '—'}
                </Txt>
              </View>
            ))}
            <Txt variant="caption" tone={gratitude.was_successful_day ? 'success' : 'secondary'} style={{ marginTop: 4 }}>
              {gratitude.was_successful_day ? 'Marked a successful day' : 'Reflected · tomorrow is a fresh start'}
            </Txt>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Txt variant="label" tone="secondary">
              {date === today ? 'Not written yet. The evening prompt will ask you, or do it now.' : 'No reflection was written for this day.'}
            </Txt>
            <Button label={date === today ? 'Wrap up today' : 'Reflect on this day'} icon="moon" size="sm" variant="navy" onPress={() => router.push({ pathname: '/wrap-up', params: { date } })} />
          </View>
        )}
      </Card>

      <AudioRecorderSheet
        visible={recorderFor !== null}
        onClose={() => setRecorderFor(null)}
        onSaved={(p, d) => attachAudio(recorderFor === -1 ? null : recorderFor, p, d)}
      />
      <OptionsSheet
        visible={!!menuEntry}
        onClose={() => setMenuEntry(null)}
        title={menuEntry ? `Entry · ${formatClock(menuEntry.created_at)}` : undefined}
        options={
          menuEntry
            ? [
                { key: 'edit', label: 'Edit text', icon: 'edit-2', onPress: () => { setEditing(menuEntry); setEditText(menuEntry.text_content); } },
                { key: 'audio', label: 'Add voice recording', icon: 'mic', onPress: () => openRecorder(menuEntry.id) },
                { key: 'photo', label: 'Add photo', icon: 'camera', onPress: () => attachPhoto(menuEntry.id) },
                { key: 'video', label: 'Add video', icon: 'video', onPress: () => attachVideo(menuEntry.id) },
                { key: 'delete', label: 'Delete entry', icon: 'trash-2', destructive: true, onPress: () => confirmDeleteEntry(menuEntry) },
              ]
            : []
        }
      />
    </Screen>
  );
}
