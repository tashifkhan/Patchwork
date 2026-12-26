import { beforeEach, expect, mock, test } from 'bun:test';

import type { Task } from '@/api/types';

const disk = new Map<string, string>();
let writes: string[] = [];
mock.module('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => disk.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      writes.push(key);
      disk.set(key, value);
    },
    removeItem: async (key: string) => { disk.delete(key); },
  },
}));

const ROOT = 'patchwork.remote-cache.v1.tasks';
const task = (id: string, list_id: string) => ({ id, uid: id, list_id, title: id, children: [], tags: [] }) as unknown as Task;
const ids = (tasks: Task[] | null) => tasks?.map((item) => item.id);

beforeEach(() => {
  disk.clear();
  writes = [];
});

test('only the lists that changed are written again', async () => {
  const { cacheRemoteTasks, cachedRemoteTasks } = await import('./local-tasks');
  const work = [task('1', 'one:work'), task('2', 'one:work')];
  const home = [task('3', 'one:home')];
  await cacheRemoteTasks('one', [...work, ...home]);
  expect(ids(await cachedRemoteTasks('one'))).toEqual(['1', '2', '3']);

  writes = [];
  await cacheRemoteTasks('one', [...work, ...home]);
  expect(writes).toEqual([]);

  await cacheRemoteTasks('one', [...work, task('3', 'one:home'), task('4', 'one:home')]);
  expect(writes).toEqual([`${ROOT}.one.one:home`]);
  expect(ids(await cachedRemoteTasks('one'))).toEqual(['1', '2', '3', '4']);

  // A list that emptied or went away leaves nothing behind.
  await cacheRemoteTasks('one', work);
  expect(ids(await cachedRemoteTasks('one'))).toEqual(['1', '2']);
  expect(disk.has(`${ROOT}.one.one:home`)).toBe(false);
});

test('the copy saved by an older version still reads, and is replaced by the next sync', async () => {
  const { cacheRemoteTasks, cachedRemoteTasks } = await import('./local-tasks');
  disk.set(`${ROOT}.two`, JSON.stringify([task('old', 'two:work')]));
  expect(ids(await cachedRemoteTasks('two'))).toEqual(['old']);
  await cacheRemoteTasks('two', [task('new', 'two:work')]);
  expect(ids(await cachedRemoteTasks('two'))).toEqual(['new']);
});

test('no copy at all is not the same as an empty one', async () => {
  const { cacheRemoteTasks, cachedRemoteTasks } = await import('./local-tasks');
  expect(await cachedRemoteTasks('three')).toBeNull();
  await cacheRemoteTasks('three', []);
  expect(await cachedRemoteTasks('three')).toEqual([]);
});

test('one unreadable list does not lose the others', async () => {
  const { cacheRemoteTasks, cachedRemoteTasks } = await import('./local-tasks');
  await cacheRemoteTasks('four', [task('1', 'four:a'), task('2', 'four:b')]);
  disk.set(`${ROOT}.four.four:a`, '{broken');
  expect(ids(await cachedRemoteTasks('four'))).toEqual(['2']);
});
