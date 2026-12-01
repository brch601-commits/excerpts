import { useSQLiteContext } from 'expo-sqlite';
import React, { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { ClockPicker, TimeAllocationPicker } from '@/components/ui/Pickers';
import { Sheet } from '@/components/ui/Sheet';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { SharingPicker } from '@/components/tasks/SharingPicker';
import { createTask, updateTask } from '@/db/repositories/tasks';
import { ensureNotificationPermission } from '@/services/notifications';
import { addMinutesToTime, nextQuarterHour } from '@/services/timeline';
import { syncTaskReminder } from '@/services/timers';
import { useAccount } from '@/state/AccountProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { DateKey, Task, TaskSharing } from '@/types';
import { combineDateAndTime, format12h, formatDayLabel, toTimeString } from '@/utils/dates';

interface TaskFormProps {
  visible: boolean;
  onClose: () => void;
  onSaved: (task: Task | null) => void;
  date: DateKey;
  task?: Task | null;
  /** Pre-fill the title (used when turning a quote into a task). */
  initialTitle?: string;
  /** Open the form already set to the joint list of this pair. */
  jointPairId?: string | null;
}

export function TaskForm({ visible, onClose, onSaved, date, task, initialTitle, jointPairId }: TaskFormProps) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const { partners, isPremium } = useAccount();
  const [sharing, setSharing] = useState<TaskSharing>('private');
  const [pairId, setPairId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [allocated, setAllocated] = useState(30 * 60);
  const [reminderOn, setReminderOn] = useState(false);
  const [reminderTime, setReminderTime] = useState('09:00');
  const [plannedOn, setPlannedOn] = useState(false);
  const [plannedStart, setPlannedStart] = useState('09:00');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    if (task) {
      setTitle(task.title);
      setNotes(task.notes ?? '');
      setAllocated(task.allocated_seconds);
      setSharing(task.joint_pair_id ? 'joint' : task.shared_with_partner ? 'shared' : 'private');
      setPairId(task.joint_pair_id ?? null);
      if (task.reminder_at) {
        setReminderOn(true);
        setReminderTime(toTimeString(new Date(task.reminder_at)));
      } else {
        setReminderOn(false);
        setReminderTime('09:00');
      }
      setPlannedOn(!!task.planned_start);
      setPlannedStart(task.planned_start || nextQuarterHour());
    } else {
      setTitle(initialTitle ?? '');
      setNotes('');
      setAllocated(30 * 60);
      setReminderOn(false);
      setReminderTime('09:00');
      setPlannedOn(false);
      setPlannedStart(nextQuarterHour());
      setSharing(jointPairId ? 'joint' : 'private');
      setPairId(jointPairId ?? null);
    }
  }, [visible, task, initialTitle, jointPairId]);

  const save = async () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Give the task a title.');
      return;
    }
    setSaving(true);
    try {
      let reminderAt: string | null = null;
      if (reminderOn) {
        const when = combineDateAndTime(date, reminderTime);
        reminderAt = when.toISOString();
        await ensureNotificationPermission();
      }
      const share = isPremium && sharing !== 'private';
      const joint = isPremium && sharing === 'joint' && pairId ? pairId : null;
      const planned = plannedOn ? plannedStart : null;
      let saved: Task | null;
      if (task) {
        await updateTask(db, task.id, {
          title: trimmed,
          notes,
          allocated_seconds: allocated,
          reminder_at: reminderAt,
          shared_with_partner: share,
          joint_pair_id: joint,
          planned_start: planned,
        });
        await syncTaskReminder(db, task.id);
        saved = { ...task, title: trimmed, notes, allocated_seconds: allocated, reminder_at: reminderAt, shared_with_partner: share ? 1 : 0, joint_pair_id: joint, planned_start: planned };
      } else {
        saved = await createTask(db, { date, title: trimmed, notes, allocated_seconds: allocated, reminder_at: reminderAt, shared_with_partner: share, joint_pair_id: joint, planned_start: planned });
        await syncTaskReminder(db, saved.id);
      }
      onSaved(saved);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the task.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={task ? 'Edit task' : 'New task'}
      footer={<Button label={task ? 'Save changes' : 'Add task'} onPress={save} loading={saving} size="lg" fullWidth />}
    >
      <Txt variant="label" tone="secondary" style={{ marginTop: -6 }}>
        {formatDayLabel(date)}
      </Txt>
      <TextField label="Title" value={title} onChangeText={setTitle} placeholder="What needs doing?" autoFocus={!task} error={error ?? undefined} returnKeyType="done" />
      <TextField label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="Details, links, checklist…" multiline />
      {isPremium && partners.length > 0 ? (
        <SharingPicker partners={partners} sharing={sharing} pairId={pairId} onChange={(next, pair) => { setSharing(next); setPairId(pair); }} />
      ) : null}
      <View style={{ gap: 10 }}>
        <Txt variant="label" tone="secondary">
          Time allocated
        </Txt>
        <TimeAllocationPicker seconds={allocated} onChange={setAllocated} />
        <Txt variant="caption" tone="tertiary" align="center">
          {allocated === 0
            ? 'No allocation: the badge runs as an open stopwatch.'
            : 'Tap the badge to start the countdown. It turns red and tracks excess time when it hits zero.'}
        </Txt>
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.cardSm,
          padding: 14,
          borderWidth: 1,
          borderColor: theme.colors.border,
        }}
      >
        <View style={{ flex: 1, paddingRight: 10 }}>
          <Txt variant="bodyStrong">Planned start time</Txt>
          <Txt variant="caption" tone="tertiary">
            {plannedOn
              ? `Slot: ${format12h(plannedStart)}${allocated > 0 ? ` – ${format12h(addMinutesToTime(plannedStart, allocated / 60))}` : ''} · compared with your actual start in the day summary`
              : 'When you set out to do it; the summary shows it next to the actual time'}
          </Txt>
        </View>
        <Switch value={plannedOn} onValueChange={setPlannedOn} trackColor={{ true: theme.colors.accent, false: theme.colors.border }} thumbColor="#FFFFFF" />
      </View>
      {plannedOn ? <ClockPicker value={plannedStart} onChange={setPlannedStart} caption={(t) => `You plan to start at ${t}`} /> : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.cardSm,
          padding: 14,
          borderWidth: 1,
          borderColor: theme.colors.border,
        }}
      >
        <View>
          <Txt variant="bodyStrong">Alarm / reminder</Txt>
          <Txt variant="caption" tone="tertiary">
            Rings at an exact time on {formatDayLabel(date)}
          </Txt>
        </View>
        <Switch value={reminderOn} onValueChange={setReminderOn} trackColor={{ true: theme.colors.accent, false: theme.colors.border }} thumbColor="#FFFFFF" />
      </View>
      {reminderOn ? (
        <ClockPicker
          value={reminderTime}
          onChange={setReminderTime}
          caption={(t) =>
            combineDateAndTime(date, reminderTime).getTime() <= Date.now()
              ? `${t} on ${formatDayLabel(date)} has already passed — the alarm will not ring`
              : `Alarm rings at ${t} on ${formatDayLabel(date)}`
          }
        />
      ) : null}
    </Sheet>
  );
}
