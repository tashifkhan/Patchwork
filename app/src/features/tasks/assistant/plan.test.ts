import { describe, expect, it } from 'bun:test';

import type { Task, TaskList } from '@/features/tasks/model';

import { describeTaskAction, parseTaskPlan, readPriority, readWhen, taskAssistantContext } from './plan';

function task(partial: Partial<Task> & Pick<Task, 'uid' | 'title'>): Task {
  return {
    id: `/cal/${partial.uid}.ics`,
    list_id: 'work',
    list_name: 'Work',
    description: '',
    markdown: '',
    completed: false,
    priority: null,
    due_at: null,
    reminder_at: null,
    tags: [],
    sort_order: null,
    parent_uid: null,
    children: [],
    etag: null,
    updated_at: null,
    ...partial,
  };
}

const lists: TaskList[] = [
  { id: 'work', href: '/work', name: 'Work', is_deck: false },
  { id: 'home', href: '/home', name: 'Home', is_deck: false },
  { id: 'deck', href: '/deck', name: 'Deck board', is_deck: true },
];

const tasks = [
  task({ uid: 'a', title: 'Dentist', children: [task({ uid: 'a1', title: 'Call them', parent_uid: 'a' })] }),
  task({ uid: 'b', title: 'Groceries', list_id: 'home', tags: ['errand'] }),
  task({ uid: 'c', title: 'Old report', completed: true, updated_at: '2026-12-20T10:00:00Z' }),
];

describe('task assistant plan', () => {
  const context = taskAssistantContext(tasks, lists);

  it('gives every to-do a short ref, open first, and keeps subtasks linked', () => {
    expect(context.tasks.map((item) => [item.ref, item.title])).toEqual([
      ['T1', 'Dentist'],
      ['T2', 'Call them'],
      ['T3', 'Groceries'],
      ['T4', 'Old report'],
    ]);
    expect(context.tasks[1].parent).toBe('T1');
    expect(context.lists.map((list) => list.id)).toEqual(['work', 'home']);
  });

  it('keeps actions that fit and drops ones that point nowhere', () => {
    const plan = parseTaskPlan(
      JSON.stringify({
        transcript: 'x',
        reply: 'ok',
        actions: [
          { type: 'set_done', refs: ['t3', 'T99'], done: true },
          { type: 'move_list', refs: ['T1'], list: 'home' },
          { type: 'move_list', refs: ['T3'], list: 'Home' },
          { type: 'create_task', title: 'Buy milk', list: 'Shopping' },
          { type: 'delete_task', refs: ['T4'] },
          { type: 'update_task', ref: 'T1', due: 'none', priority: 'high' },
          { type: 'teleport' },
        ],
      }),
      context
    );
    expect(plan.actions).toEqual([
      { type: 'set_done', refs: ['T3'], done: true },
      { type: 'move_list', refs: ['T1'], list: 'home' },
      { type: 'delete_task', refs: ['T4'] },
      expect.objectContaining({ type: 'update_task', ref: 'T1', due: null, priority: 1 }),
    ]);
    expect(plan.dropped).toEqual(['There is no "Shopping" list.', 'Patchwork can\'t do "teleport" yet.']);
  });

  it('reads dates and priorities the way the app stores them', () => {
    const day = readWhen('2026-12-24');
    expect(day && new Date(day).getHours()).toBe(23);
    const timed = readWhen('2026-12-24T09:30');
    expect(timed && new Date(timed).getHours()).toBe(9);
    expect(readWhen('clear')).toBeNull();
    expect(readWhen('soon')).toBeUndefined();
    expect(readPriority('low')).toBe(9);
    expect(readPriority('none')).toBeNull();
  });

  it('marks deletes as dangerous on the review card', () => {
    expect(describeTaskAction({ type: 'delete_task', refs: ['T1', 'T3'] }, context)).toMatchObject({
      title: 'Delete 2 to-dos',
      danger: true,
    });
  });
});
