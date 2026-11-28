import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo } from 'react';
import { Alert } from 'react-native';

import { useCelebration } from '@/components/celebration/CelebrationProvider';
import type { SheetOption } from '@/components/ui/OptionsSheet';
import { deleteTask, reorderTasks } from '@/db/repositories/tasks';
import { hapticWarning } from '@/services/haptics';
import {
  cancelTaskNotifications,
  computeTimerSnapshot,
  resetTaskTimer,
  setTaskCompletion,
  switchTimerMode,
  toggleTaskTimer,
} from '@/services/timers';
import { useApp } from '@/state/AppProvider';
import type { Task } from '@/types';

/** Shared task mutations used by the Home and Calendar screens. */
export function useTaskActions() {
  const db = useSQLiteContext();
  const { bumpData } = useApp();
  const { celebrate } = useCelebration();

  const toggleTimer = useCallback(
    async (task: Task) => {
      await toggleTaskTimer(db, task.id);
      bumpData();
    },
    [db, bumpData],
  );

  const toggleComplete = useCallback(
    async (task: Task) => {
      const completing = task.is_completed !== 1;
      const updated = await setTaskCompletion(db, task.id, completing);
      bumpData();
      if (completing && updated) {
        celebrate({ task: updated, elapsedSeconds: computeTimerSnapshot(updated).elapsed });
      }
    },
    [db, bumpData, celebrate],
  );

  /** "Task completed" from the running-timer banner: stops the timer and celebrates. */
  const completeNow = useCallback(
    async (task: Task) => {
      const updated = await setTaskCompletion(db, task.id, true);
      bumpData();
      if (updated) celebrate({ task: updated, elapsedSeconds: computeTimerSnapshot(updated).elapsed });
    },
    [db, bumpData, celebrate],
  );

  const reset = useCallback(
    async (task: Task) => {
      await resetTaskTimer(db, task.id);
      bumpData();
    },
    [db, bumpData],
  );

  const switchMode = useCallback(
    async (task: Task) => {
      const mode = computeTimerSnapshot(task).mode === 'countdown' ? 'stopwatch' : 'countdown';
      await switchTimerMode(db, task.id, mode);
      bumpData();
    },
    [db, bumpData],
  );

  const confirmDelete = useCallback(
    (task: Task, afterDelete?: () => void) => {
      hapticWarning();
      Alert.alert('Delete task?', `"${task.title}" and its time logs will be removed.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await cancelTaskNotifications(task);
            await deleteTask(db, task.id);
            afterDelete?.();
            bumpData();
          },
        },
      ]);
    },
    [db, bumpData],
  );

  const move = useCallback(
    async (tasks: Task[], task: Task, direction: -1 | 1) => {
      const ids = tasks.map((t) => t.id);
      const index = ids.indexOf(task.id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= ids.length) return;
      const tmp = ids[index];
      ids[index] = ids[target];
      ids[target] = tmp;
      await reorderTasks(db, ids);
      bumpData();
    },
    [db, bumpData],
  );

  const menuOptions = useCallback(
    (task: Task, extra: { onEdit: () => void; tasks?: Task[]; afterDelete?: () => void }): SheetOption[] => {
      const snap = computeTimerSnapshot(task);
      const options: SheetOption[] = [
        { key: 'edit', label: 'Edit task', icon: 'edit-2', onPress: extra.onEdit },
        {
          key: 'timer',
          label: snap.running ? 'Pause timer' : snap.started ? 'Resume timer' : 'Start timer',
          icon: snap.running ? 'pause' : 'play',
          disabled: task.is_completed === 1,
          onPress: () => toggleTimer(task),
        },
        {
          key: 'mode',
          label: snap.mode === 'countdown' ? 'Switch to stopwatch' : 'Switch to countdown',
          icon: 'refresh-cw',
          disabled: task.allocated_seconds === 0 || task.is_completed === 1,
          onPress: () => switchMode(task),
        },
        { key: 'reset', label: 'Reset timer', icon: 'rotate-ccw', disabled: !snap.started, onPress: () => reset(task) },
      ];
      if (extra.tasks) {
        const list = extra.tasks;
        const index = list.findIndex((t) => t.id === task.id);
        options.push({ key: 'up', label: 'Move up', icon: 'arrow-up', disabled: index <= 0, onPress: () => move(list, task, -1) });
        options.push({ key: 'down', label: 'Move down', icon: 'arrow-down', disabled: index < 0 || index >= list.length - 1, onPress: () => move(list, task, 1) });
      }
      options.push({ key: 'delete', label: 'Delete task', icon: 'trash-2', destructive: true, onPress: () => confirmDelete(task, extra.afterDelete) });
      return options;
    },
    [toggleTimer, switchMode, reset, move, confirmDelete],
  );

  return useMemo(
    () => ({ toggleTimer, toggleComplete, completeNow, reset, switchMode, confirmDelete, move, menuOptions }),
    [toggleTimer, toggleComplete, completeNow, reset, switchMode, confirmDelete, move, menuOptions],
  );
}
