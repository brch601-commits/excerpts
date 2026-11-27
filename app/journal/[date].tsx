import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, TextInput, View } from 'react-native';

import { AudioClip } from '@/components/media/AudioClip';
import { AudioRecorderSheet } from '@/components/media/AudioRecorderSheet';
import { PhotoGrid } from '@/components/media/PhotoGrid';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { getGratitude } from '@/db/repositories/gratitude';
import { addJournalMedia, deleteJournalMedia, getJournalEntry, getOrCreateJournalEntry, listJournalMedia, saveJournalText } from '@/db/repositories/journal';
import { deleteMediaFile } from '@/services/media';
import { choosePhotoSource } from '@/services/photos';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DailyGratitude, DateKey, JournalMedia } from '@/types';
import { addDays, formatDayLong, isValidDateKey, relativeDayLabel } from '@/utils/dates';

export default function JournalDayScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { today, bumpData } = useApp();
  const params = useLocalSearchParams<{ date: string }>();
  const date: DateKey = params.date && isValidDateKey(params.date) ? params.date : today;

  const [text, setText] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [media, setMedia] = useState<JournalMedia[]>([]);
  const [gratitude, setGratitude] = useState<DailyGratitude | null>(null);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const dirty = useRef(false);
  const latest = useRef('');
  latest.current = text;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const [entry, g] = await Promise.all([getJournalEntry(db, date), getGratitude(db, date)]);
    setText(entry?.text_content ?? '');
    setMedia(entry ? await listJournalMedia(db, entry.id) : []);
    setGratitude(g);
    setLoaded(true);
  }, [db, date]);

  useEffect(() => {
    setLoaded(false);
    load();
  }, [load]);

  const persist = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    await saveJournalText(db, date, latest.current);
    bumpData();
  }, [db, date, bumpData]);

  const onChangeText = (t: string) => {
    setText(t);
    dirty.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => persist().catch(() => undefined), 700);
  };

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      persist().catch(() => undefined);
    };
  }, [persist]);

  const addMedia = async (type: 'audio' | 'image', relativePath: string, duration: number | null) => {
    const entry = await getOrCreateJournalEntry(db, date);
    await addJournalMedia(db, { journal_entry_id: entry.id, type, local_uri: relativePath, duration_seconds: duration });
    setMedia(await listJournalMedia(db, entry.id));
    bumpData();
  };

  const removeMedia = (item: JournalMedia) => {
    Alert.alert(item.type === 'audio' ? 'Delete recording?' : 'Delete photo?', 'This file will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteJournalMedia(db, item.id);
          deleteMediaFile(item.local_uri);
          setMedia((prev) => prev.filter((m) => m.id !== item.id));
          bumpData();
        },
      },
    ]);
  };

  const audio = media.filter((m) => m.type === 'audio');
  const photos = media.filter((m) => m.type === 'image');

  return (
    <Screen keyboard>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="arrow-left" onPress={async () => { await persist(); router.back(); }} accessibilityLabel="Back" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <IconButton icon="chevron-left" size={36} onPress={async () => { await persist(); router.replace(`/journal/${addDays(date, -1)}`); }} accessibilityLabel="Previous day" />
          <IconButton icon="chevron-right" size={36} disabled={date >= today} onPress={async () => { await persist(); router.replace(`/journal/${addDays(date, 1)}`); }} accessibilityLabel="Next day" />
        </View>
      </View>

      <View>
        <Txt variant="micro" tone="secondary">
          JOURNAL · {relativeDayLabel(date, today).toUpperCase()}
        </Txt>
        <Txt variant="display">{formatDayLong(date)}</Txt>
      </View>

      <Card padding={16}>
        <TextInput
          value={text}
          onChangeText={onChangeText}
          editable={loaded}
          multiline
          placeholder="How did today go? What did you notice, learn, decide?"
          placeholderTextColor={theme.colors.textTertiary}
          style={{ minHeight: 180, fontSize: 16, lineHeight: 25, color: theme.colors.text, textAlignVertical: 'top' }}
          scrollEnabled={false}
        />
      </Card>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Record voice" icon="mic" variant="secondary" onPress={() => setRecorderOpen(true)} style={{ flex: 1 }} />
        <Button label="Add photo" icon="camera" variant="secondary" onPress={() => choosePhotoSource((p) => addMedia('image', p, null))} style={{ flex: 1 }} />
      </View>

      {audio.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Txt variant="micro" tone="tertiary">
            VOICE
          </Txt>
          {audio.map((a, i) => (
            <AudioClip key={a.id} relativePath={a.local_uri} durationSeconds={a.duration_seconds} title={`Recording ${i + 1}`} onDelete={() => removeMedia(a)} />
          ))}
        </View>
      ) : null}
      {photos.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Txt variant="micro" tone="tertiary">
            PHOTOS
          </Txt>
          <PhotoGrid photos={photos.map((p) => ({ id: p.id, relativePath: p.local_uri }))} onDelete={(p) => { const m = photos.find((x) => x.id === p.id); if (m) removeMedia(m); }} />
        </View>
      ) : null}

      <Card variant="tint">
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
              {date === today ? "Not written yet. The evening prompt will ask you, or do it now." : 'No reflection was written for this day.'}
            </Txt>
            <Button label={date === today ? 'Wrap up today' : 'Reflect on this day'} icon="moon" size="sm" variant="navy" onPress={() => router.push({ pathname: '/wrap-up', params: { date } })} />
          </View>
        )}
      </Card>

      <AudioRecorderSheet visible={recorderOpen} onClose={() => setRecorderOpen(false)} onSaved={(p, d) => addMedia('audio', p, d)} />
    </Screen>
  );
}
