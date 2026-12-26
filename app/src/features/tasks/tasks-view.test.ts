import { expect, test } from 'bun:test';

import type { GitHubIssue, Task } from '@/api/types';
import { collectTags, countOpenByList, groupTasks, labelsInRepo, pickTasks, shareRows } from './tasks-view';

const task = (id: string, patch: Partial<Task> = {}) =>
  ({ id, uid: id, list_id: 'a', title: id, tags: [], completed: false, due_at: null, sort_order: null, children: [], ...patch }) as unknown as Task;

test('to-dos land in one section each', () => {
  const { buckets, completed, pinned } = groupTasks([
    task('late', { due_at: '2020-01-01' }),
    task('someday'),
    task('top', { pinned: true, due_at: '2020-01-01' }),
    task('done', { completed: true, pinned: true }),
  ]);
  expect(pinned.map((t) => t.id)).toEqual(['top']);
  expect(completed.map((t) => t.id)).toEqual(['done']);
  expect(buckets.overdue.map((t) => t.id)).toEqual(['late']);
  expect(buckets.none.map((t) => t.id)).toEqual(['someday']);
});

test('counts, tags and labels', () => {
  const tasks = [task('1', { tags: ['b'], children: [task('1.1', { tags: ['a'] })] }), task('2', { completed: true })];
  expect(countOpenByList(tasks)).toEqual({ a: 1 });
  expect(collectTags(tasks)).toEqual(['a', 'b']);
  const issue = (repo: string, name: string) => ({ repo, labels: [{ name }] }) as unknown as GitHubIssue;
  expect(labelsInRepo([issue('Me/App', 'bug'), issue('me/app', 'bug'), issue('me/other', 'x')], 'me/app')).toEqual(['bug']);
  expect(labelsInRepo([issue('me/app', 'bug')], null)).toEqual([]);
});

test('picked to-dos keep the order they were picked in, including checklist items', () => {
  const tasks = [task('1', { children: [task('1.1')] }), task('2')];
  expect(pickTasks(tasks, ['2', 'gone', '1.1']).map((t) => t.id)).toEqual(['2', '1.1']);
  expect(pickTasks(tasks, null)).toEqual([]);
});

test('rows are shared out from the top, and folded sections cost nothing', () => {
  const sections = [
    { key: 'overdue', rows: 10, collapsed: false },
    { key: 'today', rows: 30, collapsed: true },
    { key: 'none', rows: 40, collapsed: false },
    { key: 'completed', rows: 5, collapsed: false },
  ];
  expect(shareRows(sections, 24)).toEqual({ overdue: 10, today: 30, none: 14, completed: 0 });
  expect(shareRows(sections, 55)).toEqual({ overdue: 10, today: 30, none: 40, completed: 5 });
});
