import { beforeEach, expect, mock, test } from 'bun:test';

import type { Task } from '@/features/tasks/model';

const calls: Record<string, number> = {};
const count = (name: string) => void (calls[name] = (calls[name] ?? 0) + 1);
const disk = new Map<string, string>();
let scheduled: { identifier: string; content: { data?: Record<string, unknown> } }[] = [];
let nextId = 0;

mock.module('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => (count('getItem'), disk.get(key) ?? null),
    setItem: async (key: string, value: string) => (count('setItem'), void disk.set(key, value)),
    removeItem: async (key: string) => (count('removeItem'), void disk.delete(key)),
    getAllKeys: async () => (count('getAllKeys'), [...disk.keys()]),
    multiGet: async (keys: string[]) => (count('multiGet'), keys.map((key) => [key, disk.get(key) ?? null])),
    multiSet: async (pairs: [string, string][]) => pairs.forEach(([key, value]) => disk.set(key, value)),
    multiRemove: async (keys: string[]) => keys.forEach((key) => disk.delete(key)),
  },
}));
mock.module('expo-constants', () => ({ default: { appOwnership: null } }));
mock.module('react-native', () => ({ Platform: { OS: 'android' } }));
mock.module('expo-notifications', () => ({
  setNotificationHandler() {},
  getPermissionsAsync: async () => ({ granted: true }),
  getAllScheduledNotificationsAsync: async () => scheduled,
  scheduleNotificationAsync: async (request: { content: { data?: Record<string, unknown> } }) => {
    nextId += 1;
    scheduled.push({ identifier: `n${nextId}`, content: request.content });
    return `n${nextId}`;
  },
  cancelScheduledNotificationAsync: async (id: string) => void (scheduled = scheduled.filter((item) => item.identifier !== id)),
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily' },
}));
mock.module('@/stores/settings-store', () => ({ useSettingsStore: { getState: () => ({ notificationsEnabled: true, defaultReminderOffsets: [0] }) } }));

// The query gives this file its own copy: another test replaces the module for the whole run.
const { syncTaskReminders } = (await import(`./notifications?${'reminders'}`)) as typeof import('./notifications');

const soon = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const task = (uid: string, change: Partial<Task> = {}) =>
  ({ id: uid, uid, account_id: 'a', list_id: 'l', title: uid, completed: false, due_at: null, reminder_at: null, children: [], ...change }) as unknown as Task;
const titles = () => scheduled.map((item) => item.content.data?.taskUid).sort();

beforeEach(() => {
  disk.clear();
  scheduled = [];
});

test('reminders follow a to-do as it is added, moved, finished and deleted', async () => {
  await syncTaskReminders([task('a', { due_at: soon(1) }), task('b', { due_at: soon(2) }), task('c')], true);
  expect(titles()).toEqual(['a', 'b']);
  const first = scheduled.map((item) => item.identifier);

  // Nothing changed: the same notifications stay.
  await syncTaskReminders([task('a', { due_at: scheduledDue('a') }), task('b', { due_at: scheduledDue('b') }), task('c')], true);
  expect(scheduled.map((item) => item.identifier)).toEqual(first);

  await syncTaskReminders([task('a', { due_at: soon(3) }), task('b', { completed: true, due_at: soon(2) }), task('c')], true);
  expect(titles()).toEqual(['a']);
  expect(scheduled[0].identifier).not.toBe(first[0]);

  await syncTaskReminders([task('c')], true);
  expect(titles()).toEqual([]);
  expect(disk.size).toBe(0);
});

/** The due time a stored reminder was made for, so a second sync sees no change. */
function scheduledDue(uid: string) {
  const record = [...disk.entries()].find(([key]) => decodeURIComponent(key).includes(`"${uid}"`) || decodeURIComponent(key).includes(uid));
  return (JSON.parse(record![1]) as { signature: string }).signature.split('\n')[1];
}

test('it cancels reminders nobody has a record of, and clears damaged records', async () => {
  await syncTaskReminders([task('a', { due_at: soon(1) })], true);
  scheduled.push({ identifier: 'stray', content: { data: { taskUid: 'a', taskAccount: 'a', taskList: 'l' } } });
  const [key] = disk.keys();
  await syncTaskReminders([task('a', { due_at: scheduledDue('a') })], true);
  expect(scheduled.map((item) => item.identifier)).not.toContain('stray');

  disk.set(key, 'not json');
  await syncTaskReminders([task('a')], true);
  expect(disk.size).toBe(0);
  expect(titles()).toEqual([]);
});

test('an unchanged list costs a few storage calls, not a few per to-do', async () => {
  const list = Array.from({ length: 500 }, (_, index) => task(`t${index}`, { completed: index % 5 >= 2, due_at: index % 5 === 0 ? soon(1 + (index % 20)) : null }));
  await syncTaskReminders(list, true);
  for (const name of Object.keys(calls)) delete calls[name];
  await syncTaskReminders(list, true);
  expect(Object.values(calls).reduce((sum, value) => sum + value, 0)).toBeLessThan(10);
});
