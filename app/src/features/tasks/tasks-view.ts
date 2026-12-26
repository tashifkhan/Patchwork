import type { GitHubIssue, Task, TaskList } from '@/api/types';
import { LOCAL_ACCOUNT_ID, LOCAL_ACCOUNT_NAME } from '@/features/tasks/local-tasks';
import { BUCKET_ORDER, bucketOf, byManualOrder, flattenTasks, type BucketKey } from '@/features/tasks/task-buckets';

/* What the Tasks screen shows, worked out from the to-dos, lists and issues. */

export function collectTags(tasks: Task[]): string[] {
  return [...new Set(flattenTasks(tasks).flatMap((task) => task.tags))].sort();
}

function countBy<T>(items: T[], key: (item: T) => string) {
  const counts: Record<string, number> = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return counts;
}

/** Open to-dos per list id. */
export function countOpenByList(tasks: Task[]) {
  return countBy(tasks.filter((task) => !task.completed), (task) => task.list_id);
}

/** Open issues per lower-case `owner/repo`. */
export function countOpenByRepo(issues: GitHubIssue[]) {
  return countBy(issues.filter((issue) => !issue.completed), (issue) => issue.repo.toLowerCase());
}

export function labelsInRepo(issues: GitHubIssue[], repo: string | null) {
  if (!repo) return [];
  const own = issues.filter((issue) => issue.repo.toLowerCase() === repo.toLowerCase());
  const names = new Set(own.flatMap((issue) => issue.labels.map((label) => label.name)));
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** Pinned to-dos first, then the date sections, then what's done. */
export function groupTasks(tasks: Task[]) {
  const buckets: Record<BucketKey, Task[]> = { overdue: [], today: [], tomorrow: [], upcoming: [], none: [] };
  const pinned: Task[] = [];
  const completed: Task[] = [];
  for (const task of tasks) {
    if (task.completed) completed.push(task);
    else if (task.pinned) pinned.push(task);
    else buckets[bucketOf(task)].push(task);
  }
  for (const key of BUCKET_ORDER) buckets[key].sort(byManualOrder);
  return { buckets, completed: completed.sort(byManualOrder), pinned: pinned.sort(byManualOrder) };
}

/** Every account that can own a list, plus this device. */
export function accountsWithLists(lists: TaskList[]) {
  // Web goes through the proxy, which owns its own accounts.
  if (process.env.EXPO_OS === 'web') return [];
  const seen = new Map<string, string>();
  for (const list of lists) {
    if (list.account_id && !seen.has(list.account_id)) {
      seen.set(list.account_id, list.account_name ?? list.account_id);
    }
  }
  if (!seen.has(LOCAL_ACCOUNT_ID)) seen.set(LOCAL_ACCOUNT_ID, LOCAL_ACCOUNT_NAME);
  return [...seen].map(([id, name]) => ({ id, name }));
}

/** The to-dos with these ids, in the order they were picked. */
export function pickTasks(tasks: Task[], ids: string[] | null) {
  if (!ids) return [];
  const byId = new Map(flattenTasks(tasks).map((task) => [task.id, task]));
  return ids.map((id) => byId.get(id)).filter((task): task is Task => task != null);
}

/**
 * How many rows each section may draw when only `budget` rows fit in this pass.
 * Sections fill from the top, and folded ones cost nothing.
 */
export function shareRows(sections: { key: string; rows: number; collapsed: boolean }[], budget: number) {
  let left = budget;
  const limits: Record<string, number> = {};
  for (const { key, rows, collapsed } of sections) {
    limits[key] = collapsed ? rows : Math.min(rows, left);
    if (!collapsed) left -= limits[key];
  }
  return limits;
}
