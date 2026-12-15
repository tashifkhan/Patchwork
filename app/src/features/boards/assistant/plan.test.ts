import { describe, expect, test } from 'bun:test';

import type { JiraBoard, JiraBoardDetail } from '@/api/jira';

import {
  actionKeys,
  boardAssistantContext,
  buildBoardAssistantPrompt,
  describeAction,
  matchColumn,
  matchSprint,
  normalizeKey,
  parseBoardPlan,
} from './plan';

const board: JiraBoard = { id: 7, accountId: 'acct', name: 'Nova board', type: 'scrum', projectKey: 'NOVA' };

const detail: JiraBoardDetail = {
  board,
  view: { kind: 'board' },
  sprints: [
    { id: 11, name: 'Sprint 11', state: 'active' },
    { id: 12, name: 'Sprint 12', state: 'future' },
  ],
  columns: [
    {
      name: 'To Do',
      statusIds: ['1'],
      issues: [
        {
          id: '1',
          key: 'NOVA-1',
          summary: 'Login crashes on Android',
          statusId: '1',
          statusName: 'To Do',
          statusCategory: 'new',
          labels: ['android'],
          assignee: { accountId: 'u-priya', displayName: 'Priya Shah' },
          sprint: { id: 11, name: 'Sprint 11', state: 'active' },
          subtasks: [{ key: 'NOVA-2', title: 'Reproduce', done: false }],
        },
      ],
    },
    { name: 'In Progress', statusIds: ['3'], issues: [] },
    { name: 'Done', statusIds: ['5'], issues: [] },
  ],
};

const context = boardAssistantContext(board, detail, { accountId: 'u-me', displayName: 'Me' });

describe('board assistant context', () => {
  test('carries columns, sprints, issues and people', () => {
    expect(context.columns).toEqual(['To Do', 'In Progress', 'Done']);
    expect(context.hasSprints).toBe(true);
    expect(context.issues[0]).toMatchObject({ key: 'NOVA-1', column: 'To Do', assignee: 'Priya Shah', sprint: 'Sprint 11' });
    expect(context.issues[0].subtasks).toEqual([{ key: 'NOVA-2', summary: 'Reproduce', done: false }]);
    expect(context.people).toEqual([{ accountId: 'u-priya', displayName: 'Priya Shah' }]);
  });

  test('the prompt marks voice requests and includes the plan being edited', () => {
    const voice = buildBoardAssistantPrompt({ context, timeContext: 'now', history: [], current: [] });
    expect(voice).toContain('spoke (the attached voice note)');
    const followUp = buildBoardAssistantPrompt({
      context,
      timeContext: 'now',
      request: 'also assign it to me',
      history: [{ request: 'open NOVA-1', reply: 'Opening it.' }],
      current: [{ type: 'open', keys: ['NOVA-1'] }],
    });
    expect(followUp).toContain('also assign it to me');
    expect(followUp).toContain('Current plan');
    expect(followUp).toContain('Earlier in this conversation');
  });
});

describe('matching', () => {
  test('keys are normalized', () => {
    expect(normalizeKey('nova-31')).toBe('NOVA-31');
    expect(normalizeKey('nova 31')).toBe('NOVA-31');
    expect(normalizeKey('the login bug')).toBeNull();
  });

  test('columns match ignoring case and spaces', () => {
    expect(matchColumn('in progress', context.columns)).toBe('In Progress');
    expect(matchColumn('InProgress', context.columns)).toBe('In Progress');
    expect(matchColumn('Review', context.columns)).toBeUndefined();
  });

  test('sprints match by word, id or name', () => {
    expect(matchSprint('active', context.sprints)).toBe('11');
    expect(matchSprint('next', context.sprints)).toBe('12');
    expect(matchSprint(12, context.sprints)).toBe('12');
    expect(matchSprint('sprint 12', context.sprints)).toBe('12');
    expect(matchSprint('backlog', context.sprints)).toBe('backlog');
    expect(matchSprint('sprint 99', context.sprints)).toBeUndefined();
  });
});

describe('parseBoardPlan', () => {
  test('keeps valid actions and explains the rest', () => {
    const plan = parseBoardPlan(
      JSON.stringify({
        transcript: 'move the login bug to in progress and make NOVA-2 its own issue',
        reply: 'Moving it.',
        actions: [
          { type: 'move_column', keys: ['nova-1'], column: 'in progress' },
          { type: 'move_column', keys: ['NOVA-1'], column: 'Review' },
          { type: 'promote_subtask', key: 'NOVA-2' },
          { type: 'make_subtask', key: 'NOVA-1', parent: 'NOVA-1' },
          { type: 'teleport', key: 'NOVA-1' },
          { type: 'create_issue', summary: 'Fix it', sprint: 'next', assignee: 'myself', subtasks: ['a', ''] },
          { type: 'update_issue', key: 'NOVA-1', dueDate: 'none' },
          { type: 'update_issue', key: 'NOVA-1' },
        ],
      }),
      context
    );
    expect(plan.actions).toEqual([
      { type: 'move_column', keys: ['NOVA-1'], column: 'In Progress' },
      { type: 'promote_subtask', key: 'NOVA-2' },
      {
        type: 'create_issue',
        summary: 'Fix it',
        description: undefined,
        issueType: undefined,
        priority: undefined,
        labels: undefined,
        dueDate: undefined,
        column: undefined,
        sprint: '12',
        assignee: 'me',
        subtasks: ['a'],
      },
      {
        type: 'update_issue',
        key: 'NOVA-1',
        summary: undefined,
        description: undefined,
        priority: undefined,
        addLabels: undefined,
        removeLabels: undefined,
        dueDate: null,
      },
    ]);
    expect(plan.dropped).toHaveLength(3);
    expect(plan.reply).toBe('Moving it.');
  });

  test('a question returns a reply and no actions', () => {
    const plan = parseBoardPlan(JSON.stringify({ transcript: 'what is mine', reply: 'NOVA-1.', actions: [] }), context);
    expect(plan.actions).toEqual([]);
    expect(plan.reply).toBe('NOVA-1.');
  });
});

describe('describing actions', () => {
  test('names issues by key and summary, sub-tasks included', () => {
    expect(describeAction({ type: 'promote_subtask', key: 'NOVA-2' }, context).detail).toBe('NOVA-2 Reproduce');
    expect(describeAction({ type: 'move_sprint', keys: ['NOVA-1'], sprint: '12' }, context).title).toBe('Move to Sprint 12');
    expect(describeAction({ type: 'delete_issue', key: 'NOVA-1' }, context).danger).toBe(true);
  });

  test('actionKeys lists what to review', () => {
    expect(actionKeys({ type: 'open', keys: ['NOVA-1', 'NOVA-2'] })).toEqual(['NOVA-1', 'NOVA-2']);
    expect(actionKeys({ type: 'make_subtask', key: 'NOVA-1', parent: 'NOVA-9' })).toEqual(['NOVA-1']);
  });

  test('the prompt carries custom instructions and notes an attached image', () => {
    const prompt = buildBoardAssistantPrompt({
      context,
      timeContext: 'now',
      request: 'log this',
      history: [],
      current: [],
      image: true,
      instructions: '  Assign new bugs to me.\n',
    });
    expect(prompt).toContain('custom instructions');
    expect(prompt).toContain('<<<\nAssign new bugs to me.\n>>>');
    expect(prompt).toContain('They attached an image');
    const plain = buildBoardAssistantPrompt({ context, timeContext: 'now', request: 'x', history: [], current: [], instructions: '   ' });
    expect(plain).not.toContain('custom instructions');
    expect(plain).not.toContain('attached an image');
  });
});
