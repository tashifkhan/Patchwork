import type { TaskList } from '@/api/types';
import { createTask, createTaskList, updateTask } from '@/features/tasks/repository';
import { flattenTasks } from '@/features/tasks/task-buckets';
import { taskListsQuery, taskQuery } from '@/features/tasks/queries';
import { queryClient, queryKeys } from '@/lib/query-client';

/** The list every raw brain dump lands in. Created on first sort. */
export const BRAIN_DUMP_LIST = 'Brain dump';

const fullDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export function isBrainDumpList(list: Pick<TaskList, 'name' | 'is_deck'>) {
  return !list.is_deck && list.name.trim().toLowerCase() === BRAIN_DUMP_LIST.toLowerCase();
}

/** `Brain dump · Tue, 24 Nov 2026` for the `YYYY-MM-DD` day key. */
export function rawDumpTitle(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return `${BRAIN_DUMP_LIST} · ${fullDay.format(new Date(y, m - 1, d))}`;
}

/**
 * Saves a day's raw dump, word for word, as one to-do in the "Brain dump"
 * list, creating the list if it isn't there. One to-do per day: sorting
 * again the same day rewrites that to-do instead of adding another.
 *
 * `ownerListId` picks the account for a new list when there are several.
 * Not a hook, so it finishes even if the screen that started it closes.
 */
export async function saveRawDump(day: string, text: string, ownerListId: string | null) {
  // Never decide the list or the to-do is missing before they have loaded.
  const [lists, snapshot] = await Promise.all([queryClient.ensureQueryData(taskListsQuery), queryClient.ensureQueryData(taskQuery)]);
  let list = lists.find(isBrainDumpList);
  if (!list) {
    const owner = lists.find((candidate) => candidate.id === ownerListId) ?? lists.find((candidate) => !candidate.is_deck);
    list = await createTaskList({ name: BRAIN_DUMP_LIST, account_id: owner?.account_id });
    void queryClient.invalidateQueries({ queryKey: queryKeys.taskLists });
  }
  const { id: listId } = list;
  const title = rawDumpTitle(day);
  const markdown = text.trim();
  const existing = flattenTasks(snapshot.tasks).find((task) => task.list_id === listId && task.title === title);
  if (existing?.markdown.trim() === markdown) return;
  if (existing) await updateTask(existing.id, { markdown }, existing.account_id);
  else await createTask({ list_id: listId, title, markdown });
  void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
}
