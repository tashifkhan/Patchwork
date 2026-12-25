import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query';

import type { Task } from '@/api/types';
import { queryKeys } from '@/lib/query-client';
import { cachedTaskSnapshot, fetchTaskLists, fetchTaskSnapshot, type TaskSnapshot } from './repository';

export const taskQuery = queryOptions({ queryKey: queryKeys.tasks, queryFn: fetchTaskSnapshot });
export const taskListsQuery = queryOptions({ queryKey: queryKeys.taskLists, queryFn: fetchTaskLists });

export function useTaskLists() {
  return useQuery(taskListsQuery);
}

export function useTasks() {
  return useQuery({ ...taskQuery, select: (snapshot) => snapshot.tasks });
}

/** True while the to-dos on screen are this device's copy of the last sync (see `seedTasksFromCache`). */
export function useTasksFromCache() {
  return useQuery({ ...taskQuery, select: (snapshot) => !!snapshot.fromCache }).data ?? false;
}

export function useTaskWarnings() {
  return useQuery({ ...taskQuery, select: (snapshot) => snapshot.warnings }).data;
}

export function updateCachedTasks(client: QueryClient, update: (tasks: Task[]) => Task[]) {
  return client.setQueryData<TaskSnapshot>(queryKeys.tasks, (snapshot) =>
    snapshot && { ...snapshot, tasks: update(snapshot.tasks) },
  );
}

/**
 * Put the last synced to-dos on screen before the network answers. Runs once at
 * launch; does nothing if a real sync already landed. The cached copy is marked as
 * old (`updatedAt: 0`) so the sync still runs and replaces it.
 */
export async function seedTasksFromCache(client: QueryClient) {
  if (client.getQueryData(queryKeys.tasks)) return;
  const snapshot = await cachedTaskSnapshot().catch(() => null);
  if (!snapshot || client.getQueryData(queryKeys.tasks)) return;
  client.setQueryData<TaskSnapshot>(queryKeys.tasks, snapshot, { updatedAt: 0 });
}
