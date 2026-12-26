import { describe, expect, it } from 'bun:test';

import type { GitHubIssue } from '@/api/types';
import type { Task, TaskList } from '@/features/tasks/model';
import { buildAssistantPrompt, runAssistantLoop } from '@/features/assistant/engine';

import { todoDomain, type TodoEnv } from './domain';
import { describeTaskAction, parseTaskActions, readPriority, readRepeat, readWhen, taskAssistantContext } from './plan';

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

const now = new Date(2026, 11, 22, 10, 0);
const at = (d: number, h = 23, m = 59) => new Date(2026, 11, d, h, m).toISOString();
const tasks = [
  task({ uid: 'a', title: 'Dentist', due_at: at(21), children: [task({ uid: 'a1', title: 'Call them', parent_uid: 'a' })] }),
  task({ uid: 'b', title: 'Groceries', list_id: 'home', tags: ['errand'], due_at: at(22) }),
  task({ uid: 'c', title: 'Old report', completed: true, updated_at: at(21, 9) }),
  task({ uid: 'd', title: 'Plan trip', markdown: 'Book flights to Goa' }),
  task({ uid: 'e', title: 'Standup', start_at: at(22, 11, 0), due_at: at(22, 11, 30) }),
];
const github = [
  { id: 1, number: 12, repositoryId: 1, repo: 'taf/app', title: 'Crash on login', body: 'Stack trace…', state: 'open', labels: [], assignees: [], created_at: '', updated_at: at(20), html_url: 'https://github.com/taf/app/issues/12', completed: false, source: 'github', canWrite: true, readOnly: false },
] as unknown as GitHubIssue[];

const context = taskAssistantContext(tasks, lists, github);
const env: TodoEnv = {
  context,
  events: async () => [
    { id: 'e1', calendarId: 'c', calendarTitle: 'Work', color: null, title: 'Lunch', location: null, start: at(22, 13, 0), end: at(22, 14, 0), allDay: false },
  ],
  mondayFirst: true,
  now,
};
const tool = (name: string) => todoDomain.tools.find((candidate) => candidate.name === name)!;

describe('to-do assistant', () => {
  it('indexes every to-do with a short ref, open first', () => {
    expect(context.tasks.map((item) => `${context.refOf.get(item)} ${item.title}`)).toEqual([
      'T1 Dentist',
      'T2 Call them',
      'T3 Groceries',
      'T4 Plan trip',
      'T5 Standup',
      'T6 Old report',
    ]);
    expect(context.lists.map((list) => list.id)).toEqual(['work', 'home']);
  });

  it('sends a map, not the to-dos, and lists what is urgent', () => {
    const prompt = buildAssistantPrompt({
      domain: todoDomain, env, timeContext: 'now', request: 'hi', attached: [], history: [], current: [], lookups: [], final: false,
    });
    expect(prompt).toContain('Work | 4 | 1');
    expect(prompt).toContain('Overdue 1');
    expect(prompt).toContain('T1 | Dentist');
    expect(prompt).not.toContain('Plan trip');
    expect(prompt).toContain('find_todos(');
    expect(prompt).toContain('taf/app');
  });

  it('finds, filters and details to-dos through tools', async () => {
    expect(await tool('find_todos').run({ query: 'goa flights' }, env)).toContain('T4 | Plan trip');
    expect(await tool('find_todos').run({ query: 'report' }, env)).toBe('(none)');
    expect(await tool('find_todos').run({ query: 'report', done: true }, env)).toContain('T6');
    expect(await tool('todos_due').run({ range: 'today' }, env)).toContain('T3 | Groceries');
    expect(await tool('todos_in_list').run({ list: 'Gym' }, env)).toContain('No list called "Gym"');
    expect(await tool('todos_tagged').run({ tag: '#errand' }, env)).toContain('T3');
    expect(await tool('get_todos').run({ refs: ['t1'] }, env)).toContain('[ ] T2 Call them');
    expect(await tool('github_issues').run({ query: 'login' }, env)).toContain('taf/app#12 | Crash on login');
  });

  it('finds free time around events and time blocks', async () => {
    const free = await tool('free_time').run({ day: 'today' }, env);
    expect(free).toContain('09:00 to 11:00');
    expect(free).toContain('11:30 to 13:00');
    expect(free).toContain('14:00 to 18:00');
  });

  it('keeps actions that fit and drops ones that point nowhere', () => {
    const plan = parseTaskActions(
      [
        { type: 'set_done', refs: ['t3', 'T99'], done: true },
        { type: 'move_list', refs: ['T1'], list: 'home' },
        { type: 'move_list', refs: ['T3'], list: 'Home' },
        { type: 'create_task', title: 'Buy milk', list: 'Shopping' },
        { type: 'delete_task', refs: ['T6'] },
        { type: 'update_task', ref: 'T1', due: 'none', priority: 'high', repeat: 'weekly' },
        { type: 'create_list', name: 'work' },
        { type: 'github_state', refs: ['TAF/app#12'], state: 'close' },
        { type: 'teleport' },
      ],
      context
    );
    expect(plan.actions).toEqual([
      { type: 'set_done', refs: ['T3'], done: true },
      { type: 'move_list', refs: ['T1'], list: 'home' },
      { type: 'delete_task', refs: ['T6'] },
      expect.objectContaining({ type: 'update_task', ref: 'T1', due: null, priority: 1, repeat: 'FREQ=WEEKLY' }),
      { type: 'github_state', refs: ['taf/app#12'], state: 'closed' },
    ]);
    expect(plan.dropped).toEqual(['There is no "Shopping" list.', 'There is already a "work" list.', 'Patchwork can\'t do "teleport" yet.']);
  });

  it('reads dates, priorities and repeats the way the app stores them', () => {
    const day = readWhen('2026-12-24');
    expect(day && new Date(day).getHours()).toBe(23);
    const timed = readWhen('2026-12-24T09:30');
    expect(timed && new Date(timed).getHours()).toBe(9);
    expect(readWhen('clear')).toBeNull();
    expect(readWhen('soon')).toBeUndefined();
    expect(readPriority('low')).toBe(9);
    expect(readPriority('none')).toBeNull();
    expect(readRepeat('weekdays')).toBe('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
    expect(readRepeat('none')).toBeNull();
  });

  it('marks deletes as dangerous on the review card', () => {
    expect(describeTaskAction({ type: 'delete_task', refs: ['T1', 'T3'] }, context)).toMatchObject({
      title: 'Delete 2 to-dos',
      danger: true,
    });
  });
});

it('uses completion dates before edit dates and filters the bin by current list', async () => {
  const source: TodoEnv = {
    ...env,
    context: taskAssistantContext([...tasks, task({ uid: 'old', title: 'Prototype', completed: true, completed_at: at(1), updated_at: at(22) })], lists),
    deleted: async () => ['home', 'work', 'removed'].map((id) => ({
      id, deletedAt: at(21), listName: id, task: { list_id: id, uid: id, title: 'Deleted ' + id },
    })),
  };
  const all = await tool('history').run({}, source);
  expect(all).toContain('Prototype');
  expect(all).toContain('Deleted home');
  expect(all).not.toContain('Deleted removed');
  const recent = await tool('history').run({ list: 'work', range: 'last 7 days' }, source);
  expect(recent).toContain('Deleted work');
  expect(recent).toContain('completion unknown, edited');
  expect(recent).not.toContain('Deleted home');
  expect(recent).not.toContain('Prototype');
});

it('can read closed GitHub issues outside the live view without adding action refs', async () => {
  const source: TodoEnv = {
    ...env,
    githubHistory: async (state) => {
      expect(state).toBe('closed');
      return { issues: [{ ...github[0], number: 8, title: 'Archived bug', state: 'closed' }], warnings: [] };
    },
  };
  expect(await tool('github_issues').run({ state: 'closed' }, source)).toContain('Archived bug');
  expect(context.githubByRef.has('taf/app#8')).toBe(false);
});

it('uses the prior GitHub question for a spoken history follow-up without reading the task bin', async () => {
  const result = await runAssistantLoop<TodoEnv>({
    domain: todoDomain,
    env: {
      ...env,
      githubHistory: async () => ({ issues: [{ ...github[0], title: 'Old issue', state: 'closed' }], warnings: [] }),
      deleted: async () => { throw new Error('Unexpected task history request'); },
    },
    request: { voice: true },
    attached: [], current: [], timeContext: 'now',
    history: [{ request: 'What are my GitHub issues about?', reply: 'Login.' }],
    generate: async (prompt, round) => {
      if (!round) return JSON.stringify({ transcript: 'Historically?', reply: 'Only open issues are visible.' });
      expect(prompt).toContain('Old issue');
      return JSON.stringify({ reply: 'Found a closed issue.' });
    },
  });
  expect(result.lookups.map((entry) => entry.call.tool)).toEqual(['github_issues']);
  expect(result.reply).toBe('Found a closed issue.');
});
