import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Task, TaskCreate, TaskList, TaskUpdate } from '@/api/types';
import { addToRecycleBin, MAX_RECYCLE_BIN_ENTRIES, type BinEntry } from '@/lib/recycle-bin';
import { randomUuid } from '@/lib/uuid';
import { buildTaskTree } from './model';
import { flattenTasks } from './task-buckets';
import { normalizeTags } from './tags';

/**
 * Lists and to-dos that live only on this device, for people without a
 * CalDAV account or who want a few private lists. They behave like any other
 * account in the task API: list ids are `local:<slug>`, task ids `local://…`.
 *
 * Also keeps the last lists and tasks each CalDAV account returned, so the
 * app can show them (and pick a list for an offline save) with no connection.
 */

export const LOCAL_ACCOUNT_ID = 'local';
export const LOCAL_ACCOUNT_NAME = 'On this device';
const LOCAL_TASK_PREFIX = 'local://tasks/';
const LOCAL_LIST_HREF = 'local://lists/';

const STORE_KEY = 'patchwork.local-tasks.v1';
const CACHE_KEY = 'patchwork.remote-cache.v1';

interface LocalListRecord {
  slug: string;
  name: string;
}

interface LocalStore {
  lists: LocalListRecord[];
  /** Flat; children are rebuilt from `parent_uid` when read. */
  tasks: Task[];
  restoredBinEntries?: string[];
}

let writing: Promise<unknown> = Promise.resolve();

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? ({ ...fallback, ...(JSON.parse(raw) as T) }) : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Serialised read-modify-write, so overlapping saves never lose each other.
 * Unlike `readJson` this throws on a failed read: writing the fallback back
 * would wipe every on-device to-do.
 */
function update<T>(key: string, fallback: T, change: (value: T) => T | Promise<T>): Promise<T> {
  const run = writing.then(async () => {
    const raw = await AsyncStorage.getItem(key);
    const current = raw ? ({ ...fallback, ...(JSON.parse(raw) as T) }) : fallback;
    const next = await change(current);
    await AsyncStorage.setItem(key, JSON.stringify(next));
    return next;
  });
  writing = run.catch(() => {});
  return run;
}

const emptyStore = (): LocalStore => ({ lists: [], tasks: [] });

export function isLocalListId(listId: string | undefined | null): boolean {
  return !!listId && listId.startsWith(`${LOCAL_ACCOUNT_ID}:`);
}

export function isLocalTaskId(taskId: string) {
  return taskId.startsWith(LOCAL_TASK_PREFIX);
}

function toList(record: LocalListRecord): TaskList {
  return {
    id: `${LOCAL_ACCOUNT_ID}:${record.slug}`,
    href: `${LOCAL_LIST_HREF}${record.slug}/`,
    name: record.name,
    is_deck: false,
    supported_components: ['VTODO'],
    account_id: LOCAL_ACCOUNT_ID,
    account_name: LOCAL_ACCOUNT_NAME,
  };
}

export async function getLocalLists(): Promise<TaskList[]> {
  return (await readJson(STORE_KEY, emptyStore())).lists.map(toList);
}

/** With no account configured, a fresh install gets one list so the + button just works. */
export async function ensureDefaultLocalList(): Promise<TaskList[]> {
  const store = await update(STORE_KEY, emptyStore(), (current) =>
    current.lists.length > 0 ? current : { ...current, lists: [{ slug: 'tasks', name: 'Tasks' }] }
  );
  return store.lists.map(toList);
}

export async function createLocalList(name: string): Promise<TaskList> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('List name cannot be empty.');
  let created: LocalListRecord | null = null;
  await update(STORE_KEY, emptyStore(), (current) => {
    const base = slugify(trimmed);
    let slug = base;
    for (let n = 2; current.lists.some((list) => list.slug === slug); n += 1) slug = `${base}-${n}`;
    created = { slug, name: trimmed };
    return { ...current, lists: [...current.lists, created] };
  });
  return toList(created!);
}

export async function renameLocalList(listId: string, name: string): Promise<TaskList> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('List name cannot be empty.');
  const slug = listSlug(listId);
  const store = await update(STORE_KEY, emptyStore(), (current) => ({
    lists: current.lists.map((list) => (list.slug === slug ? { ...list, name: trimmed } : list)),
    tasks: current.tasks.map((task) => (task.list_id === listId ? { ...task, list_name: trimmed } : task)),
  }));
  const record = store.lists.find((list) => list.slug === slug);
  if (!record) throw new Error('Task list not found');
  return toList(record);
}

export async function deleteLocalList(listId: string) {
  const slug = listSlug(listId);
  await update(STORE_KEY, emptyStore(), (current) => ({
    lists: current.lists.filter((list) => list.slug !== slug),
    tasks: current.tasks.filter((task) => task.list_id !== listId),
  }));
}

export async function getLocalTasks(): Promise<Task[]> {
  return (await readJson(STORE_KEY, emptyStore())).tasks.map((task) => ({ ...task, children: [] }));
}

export async function getLocalTask(taskId: string): Promise<Task | null> {
  return (await getLocalTasks()).find((task) => task.id === taskId) ?? null;
}

export async function createLocalTask(payload: TaskCreate): Promise<Task> {
  const store = await update(STORE_KEY, emptyStore(), (current) => {
    const list = current.lists.find((record) => `${LOCAL_ACCOUNT_ID}:${record.slug}` === payload.list_id);
    if (!list) throw new Error('Task list not found');
    const exists = current.tasks.some((task) => task.uid === payload.uid);
    const uid = !exists && payload.uid ? payload.uid : randomUuid();
    const task = localTask(payload, list, uid);
    return { ...current, tasks: [...current.tasks, task] };
  });
  return store.tasks[store.tasks.length - 1];
}

function localTask(payload: TaskCreate, list: LocalListRecord, uid: string): Task {
  return {
    id: `${LOCAL_TASK_PREFIX}${uid}`,
    uid,
    list_id: payload.list_id,
    list_name: list.name,
    account_id: LOCAL_ACCOUNT_ID,
    account_name: LOCAL_ACCOUNT_NAME,
    title: payload.title,
    description: payload.markdown ?? '',
    markdown: payload.markdown ?? '',
    completed: payload.completed ?? false,
    completed_at: payload.completed ? new Date().toISOString() : null,
    priority: payload.priority ?? null,
    due_at: payload.due_at ?? null,
    reminder_at: payload.reminder_at ?? null,
    tags: normalizeTags(payload.tags ?? []),
    sort_order: payload.sort_order ?? null,
    start_at: payload.start_at ?? null,
    rrule: payload.rrule ?? null,
    pinned: payload.pinned ?? false,
    attachments: payload.attachments,
    parent_uid: payload.parent_uid ?? null,
    children: [],
    etag: null,
    updated_at: new Date().toISOString(),
  };
}

/** Restore the root and checklist in one storage write, remapping any UID collisions. */
export async function restoreLocalTaskTree(entry: BinEntry, destination?: string) {
  await update(STORE_KEY, emptyStore(), (current) => {
    const restoredEntries = current.restoredBinEntries ?? [];
    // The bin is a separate store. A failed bin cleanup must not restore a copy.
    if (restoredEntries.includes(entry.id)) return current;
    const tasks = [entry.task, ...(entry.checklist ?? [])];
    const rootListId = destination ?? entry.task.list_id;
    const lists = new Map(current.lists.map((list) => [`local:${list.slug}`, list]));
    if (!lists.has(rootListId)) throw new Error('Task list not found');
    const used = new Set(current.tasks.map((task) => task.uid));
    const uids = new Map<string, string>();
    for (const task of tasks) {
      let uid = task.uid;
      while (used.has(uid)) uid = randomUuid();
      used.add(uid);
      uids.set(task.uid, uid);
    }

    const restored = tasks.map((task) => {
      const listId = destination ?? (lists.has(task.list_id) ? task.list_id : rootListId);
      const parentUid = task.parent_uid;
      return localTask({
        ...task,
        list_id: listId,
        parent_uid: parentUid ? uids.get(parentUid) ?? parentUid : null,
      }, lists.get(listId)!, uids.get(task.uid)!);
    });
    return {
      ...current,
      tasks: [...current.tasks, ...restored],
      restoredBinEntries: [...restoredEntries, entry.id].slice(-MAX_RECYCLE_BIN_ENTRIES),
    };
  });
}

export async function updateLocalTask(taskId: string, patch: TaskUpdate): Promise<Task> {
  const { etag: _etag, list_id: listId, ...fields } = patch;
  let updated: Task | null = null;
  await update(STORE_KEY, emptyStore(), (current) => {
    const list = listId ? current.lists.find((record) => `${LOCAL_ACCOUNT_ID}:${record.slug}` === listId) : null;
    return {
      ...current,
      tasks: current.tasks.map((task) => {
        if (task.id !== taskId) return task;
        updated = {
          ...task,
          ...fields,
          ...(fields.completed !== undefined && fields.completed !== task.completed
            ? { completed_at: fields.completed ? new Date().toISOString() : null } : {}),
          ...(fields.markdown !== undefined ? { description: fields.markdown } : {}),
          ...(fields.tags !== undefined ? { tags: normalizeTags(fields.tags) } : {}),
          ...(list ? { list_id: listId!, list_name: list.name } : {}),
          updated_at: new Date().toISOString(),
        };
        return updated;
      }),
    };
  });
  if (!updated) throw new Error('This to-do is no longer on this device.');
  return updated;
}

export async function deleteLocalTask(taskId: string) {
  await update(STORE_KEY, emptyStore(), (current) => ({
    ...current,
    tasks: current.tasks.filter((task) => task.id !== taskId),
  }));
}

/** Preserve a complete local checklist before removing it from the active list. */
export async function trashLocalTask(taskId: string) {
  await update(STORE_KEY, emptyStore(), async (current) => {
    const root = flattenTasks(buildTaskTree(current.tasks)).find((task) => task.id === taskId);
    if (!root) return current;
    await addToRecycleBin([root], { keepChecklist: true });
    const ids = new Set(flattenTasks([root]).map((task) => task.id));
    return { ...current, tasks: current.tasks.filter((task) => !ids.has(task.id)) };
  });
}

// ── Last-known server data, for offline use ────────────────────────────

// One row per list keeps each value small: Android's AsyncStorage can't read
// back a single row much over 2 MB. The account's own row names the lists.
// Before 1.20.1 that row held every to-do in one array, and still reads.
const cacheKey = (kind: 'lists' | 'tasks', accountId: string) => `${CACHE_KEY}.${kind}.${accountId}`;

export async function cacheRemoteLists(accountId: string, lists: TaskList[]) {
  await AsyncStorage.setItem(cacheKey('lists', accountId), JSON.stringify(lists));
}

const listRowKey = (accountId: string, listId: string) => `${cacheKey('tasks', accountId)}.${listId}`;

/** What each row was last written from. A list that didn't change keeps the same to-do objects. */
const written = new Map<string, Task[]>();
/** The lists named in each account's row, as last written. */
const writtenLists = new Map<string, string>();
let caching: Promise<unknown> = Promise.resolve();

/** Flat tasks, so pending offline subtasks can still attach to cached parents. Writes only the lists that changed. */
export function cacheRemoteTasks(accountId: string, tasks: Task[]): Promise<void> {
  const run = caching.then(() => writeRemoteTasks(accountId, flattenTasks(tasks)));
  caching = run.catch(() => {});
  return run;
}

async function writeRemoteTasks(accountId: string, tasks: Task[]) {
  const byList = new Map<string, Task[]>();
  for (const task of tasks) {
    const group = byList.get(task.list_id);
    if (group) group.push(task);
    else byList.set(task.list_id, [task]);
  }
  for (const [listId, group] of byList) {
    const key = listRowKey(accountId, listId);
    const before = written.get(key);
    if (before?.length === group.length && before.every((task, index) => task === group[index])) continue;
    await AsyncStorage.setItem(key, JSON.stringify(group.map((task) => ({ ...task, children: [] }))));
    written.set(key, group);
  }
  // The account's row goes last, so it never names a list that isn't stored yet.
  const index = JSON.stringify({ lists: [...byList.keys()] });
  if (writtenLists.get(accountId) === index) return;
  const gone = (await cachedListIds(accountId)).filter((listId) => !byList.has(listId));
  await AsyncStorage.setItem(cacheKey('tasks', accountId), index);
  writtenLists.set(accountId, index);
  for (const listId of gone) {
    written.delete(listRowKey(accountId, listId));
    await AsyncStorage.removeItem(listRowKey(accountId, listId));
  }
}

async function cachedListIds(accountId: string): Promise<string[]> {
  const index = await readJson<{ lists?: string[] }>(cacheKey('tasks', accountId), {});
  return Array.isArray(index.lists) ? index.lists : [];
}

export async function cachedRemoteLists(accountId: string): Promise<TaskList[] | null> {
  return readArray<TaskList>(cacheKey('lists', accountId));
}

export async function cachedRemoteTasks(accountId: string): Promise<Task[] | null> {
  const whole = await readArray<Task>(cacheKey('tasks', accountId));
  if (whole) return whole;
  if (!(await AsyncStorage.getItem(cacheKey('tasks', accountId)).catch(() => null))) return null;
  const rows = await Promise.all(
    (await cachedListIds(accountId)).map((listId) => readArray<Task>(listRowKey(accountId, listId)))
  );
  return rows.flatMap((row) => row ?? []);
}

/** Any list we know about, cached or local, for labelling an offline save. */
export async function findKnownList(listId: string): Promise<TaskList | null> {
  if (isLocalListId(listId)) return (await getLocalLists()).find((list) => list.id === listId) ?? null;
  const accountId = listId.split(':')[0];
  return (await cachedRemoteLists(accountId))?.find((list) => list.id === listId) ?? null;
}

async function readArray<T>(key: string): Promise<T[] | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

function listSlug(listId: string) {
  return listId.slice(LOCAL_ACCOUNT_ID.length + 1);
}

function slugify(value: string) {
  const slug = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || `list-${Date.now().toString(36)}`;
}
