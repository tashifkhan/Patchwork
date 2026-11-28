import { Platform } from 'react-native';

import type { TaskSnapshot } from '@/features/tasks/repository';
import { queryClient, queryKeys } from '@/lib/query-client';
import { useSettingsStore } from '@/stores/settings-store';

import { usePomodoroStore } from '@/stores/pomodoro-store';

import { pushBoardsWidget } from './boards-snapshot';
import { pushFocusWidget } from './focus-snapshot';
import { pushAllWidgets } from './snapshot';

let unsubscribe: (() => void) | null = null;
let debounce: ReturnType<typeof setTimeout> | null = null;

function schedulePush() {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => {
    const tasks = queryClient.getQueryData<TaskSnapshot>(queryKeys.tasks)?.tasks;
    if (tasks) pushAllWidgets(tasks).catch((error) => console.warn('Widget push failed', error));
    try {
      pushBoardsWidget();
    } catch {
      // A bad board snapshot must not stop the task widgets from updating.
    }
  }, 500);
}

/**
 * Subscribes to the React Query cache and pushes widget snapshots once it settles.
 * Also listens for a newly opened board, which changes what the Boards widget shows.
 */
export function startWidgetObserver(): () => void {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return () => {};
  if (unsubscribe) return unsubscribe;

  const stopCache = queryClient.getQueryCache().subscribe(schedulePush);
  const stopSettings = useSettingsStore.subscribe((state, previous) => {
    if (state.recentBoards[0] !== previous.recentBoards[0] || state.hydrated !== previous.hydrated) {
      schedulePush();
    }
  });
  // The Focus widget follows the timer: start, pause, phase change, a logged session.
  const stopTimer = usePomodoroStore.subscribe((state, previous) => {
    if (
      state.phase !== previous.phase ||
      state.endsAt !== previous.endsAt ||
      state.startedAt !== previous.startedAt ||
      state.history !== previous.history
    ) {
      pushFocusWidget();
    }
  });
  pushFocusWidget();
  // Push once on start too: tasks restored from the cache don't fire a change, and an app
  // update brings new widget layouts that only draw once a snapshot lands.
  schedulePush();
  unsubscribe = () => {
    stopCache();
    stopSettings();
    stopTimer();
    if (debounce) clearTimeout(debounce);
    debounce = null;
    unsubscribe = null;
  };
  return unsubscribe;
}
