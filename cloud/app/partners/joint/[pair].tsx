import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { OptionsSheet } from '@/components/ui/OptionsSheet';
import { TaskDetailSheet } from '@/components/tasks/TaskDetailSheet';
import { TaskForm } from '@/components/tasks/TaskForm';
import { TaskRow } from '@/components/tasks/TaskRow';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Screen } from '@/components/ui/Screen';
import { Txt } from '@/components/ui/Typography';
import { deleteTask } from '@/db/repositories/tasks';
import { useAsyncData } from '@/hooks/useAsyncData';
import { useTaskActions } from '@/hooks/useTaskActions';
import { useTicker } from '@/hooks/useTicker';
import { cancelTaskNotifications } from '@/services/timers';
import { useAccount } from '@/state/AccountProvider';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';
import type { Task } from '@/types';
import { formatDayLabel } from '@/utils/dates';

/**
 * The joint list of a partnership: ordinary tasks whose `joint_pair_id` is
 * this pair. They live on both phones (synced through the pair), appear in
 * both to-do lists on their date, and either partner can time, tick, edit or
 * delete them.
 */
export default function JointListScreen() {
  const theme = useTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const { pair, name } = useLocalSearchParams<{ pair: string; name?: string }>();
  const { today, bumpData, dataVersion } = useApp();
  const { partners, sync } = useAccount();
  const partnerName = name ?? partners.find((p) => p.pair_id === pair)?.name ?? 'your partner';
  const now = useTicker(true, 1000);
  const actions = useTaskActions();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [menuTask, setMenuTask] = useState<Task | null>(null);

  const { data: tasks } = useAsyncData(
    () => db.getAllAsync<Task>('SELECT * FROM tasks WHERE joint_pair_id = ? ORDER BY date DESC, sort_order ASC, created_at ASC', [pair]),
    [pair, dataVersion],
  );
  const list = tasks ?? [];
  const detail = list.find((t) => t.id === detailId) ?? null;

  const groups = useMemo(() => {
    const map = new Map<string, Task[]>();
    list.forEach((t) => map.set(t.date, [...(map.get(t.date) ?? []), t]));
    return [...map.entries()];
  }, [list]);

  const openCount = list.filter((t) => !t.is_completed).length;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <View style={{ flex: 1 }}>
          <Txt variant="display">Joint list</Txt>
          <Txt variant="label" tone="secondary">
            With {partnerName} · {openCount} open · {sync.state === 'offline' ? 'will sync when online' : sync.pending > 0 ? `${sync.pending} to sync` : 'synced'}
          </Txt>
        </View>
      </View>

      <Card variant="tint">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name="git-merge" size={20} color={theme.colors.accentStrong} />
          </View>
          <Txt variant="label" style={{ flex: 1 }}>
            Tasks here show up in both of your to-do lists on their day. Either of you can start the timer, tick them off or edit them.
          </Txt>
        </View>
        <Button label="Add a joint task" icon="plus" size="sm" onPress={() => { setEditing(null); setFormOpen(true); }} style={{ marginTop: 12, alignSelf: 'flex-start' }} />
      </Card>

      {list.length === 0 ? (
        <EmptyState icon="git-merge" title="Nothing here yet" body={`Add the first task you and ${partnerName} will both see.`} actionLabel="Add task" onAction={() => { setEditing(null); setFormOpen(true); }} />
      ) : (
        groups.map(([date, rows]) => (
          <View key={date} style={{ gap: 8 }}>
            <Txt variant="micro" tone="tertiary">
              {date === today ? 'TODAY' : formatDayLabel(date).toUpperCase()}
            </Txt>
            {rows.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                now={now}
                onToggleComplete={() => actions.toggleComplete(task)}
                onToggleTimer={() => actions.toggleTimer(task)}
                onComplete={() => actions.completeNow(task)}
                onOpenMenu={() => setMenuTask(task)}
                onPress={() => setDetailId(task.id)}
              />
            ))}
          </View>
        ))
      )}

      <TaskForm visible={formOpen} onClose={() => setFormOpen(false)} onSaved={() => bumpData()} date={today} task={editing} jointPairId={pair} />
      <TaskDetailSheet
        task={detail}
        now={now}
        onClose={() => setDetailId(null)}
        onEdit={() => { if (detail) { setEditing(detail); setDetailId(null); setFormOpen(true); } }}
        onToggleTimer={() => detail && actions.toggleTimer(detail)}
        onComplete={() => { if (detail) { setDetailId(null); actions.completeNow(detail); } }}
        onReset={() => detail && actions.reset(detail)}
        onSwitchMode={() => detail && actions.switchMode(detail)}
        onDelete={async () => { if (detail) { setDetailId(null); await cancelTaskNotifications(detail); await deleteTask(db, detail.id); bumpData(); } }}
      />
      <OptionsSheet
        visible={!!menuTask}
        onClose={() => setMenuTask(null)}
        title={menuTask?.title ?? ''}
        options={[
          { key: 'edit', label: 'Edit', icon: 'edit-2', onPress: () => { if (menuTask) { setEditing(menuTask); setFormOpen(true); } } },
          { key: 'delete', label: 'Delete for both of you', icon: 'trash-2', destructive: true, onPress: async () => { if (menuTask) { await cancelTaskNotifications(menuTask); await deleteTask(db, menuTask.id); bumpData(); } } },
        ]}
      />
    </Screen>
  );
}
