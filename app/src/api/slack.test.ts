import { describe, expect, test } from 'bun:test';

import { mapSlackListItems, mapSlackReminders, parentsFirst, parseSlackListRef } from './slack';

describe('parseSlackListRef', () => {
  test('reads the list id from a Slack link', () => {
    expect(parseSlackListRef('https://acme.slack.com/lists/T0123ABC/F07ABC1234?record_id=Rec1')).toEqual({
      id: 'F07ABC1234',
      url: 'https://acme.slack.com/lists/T0123ABC/F07ABC1234',
    });
  });

  test('accepts a bare list id', () => {
    expect(parseSlackListRef(' F07ABC1234 ')).toEqual({ id: 'F07ABC1234', url: null });
  });

  test('rejects other sites and links without a list id', () => {
    expect(parseSlackListRef('https://example.com/lists/T1/F07ABC1234')).toBeNull();
    expect(parseSlackListRef('https://acme.slack.com/archives/C0123')).toBeNull();
    expect(parseSlackListRef('not a link')).toBeNull();
  });
});

describe('mapSlackListItems', () => {
  const list = { id: 'F07ABC1234', name: 'Launch', url: 'https://acme.slack.com/lists/T1/F07ABC1234' };
  const schema = [
    { id: 'ColTitle', key: 'name', type: 'text', is_primary_column: true },
    { id: 'ColDone', key: 'todo_completed', type: 'todo_completed' },
    { id: 'ColDue', key: 'todo_due_date', type: 'todo_due_date' },
  ];

  test('takes the title, done state and due date from the typed columns', () => {
    const [item] = mapSlackListItems(list, [
      {
        id: 'Rec1',
        fields: [
          { column_id: 'ColTitle', text: 'Ship *the* thing' },
          { column_id: 'ColDone', checkbox: true },
          { column_id: 'ColDue', date: ['2026-12-20'] },
        ],
      },
    ], schema);
    expect(item).toEqual({
      key: 'list:F07ABC1234:Rec1',
      source: 'list',
      sourceName: 'Launch',
      title: 'Ship the thing',
      done: true,
      dueAt: '2026-12-20',
      url: 'https://acme.slack.com/lists/T1/F07ABC1234?record_id=Rec1',
      parentKey: null,
    });
  });

  test('falls back to a completed status and links subtasks to their parent', () => {
    const [item] = mapSlackListItems(list, [
      {
        id: 'Rec2',
        parent_record_id: 'Rec1',
        fields: [
          { key: 'name', text: 'Write notes' },
          { key: 'status', select: ['completed'] },
        ],
      },
    ], []);
    expect(item.title).toBe('Write notes');
    expect(item.done).toBe(true);
    expect(item.parentKey).toBe('list:F07ABC1234:Rec1');
  });
});

test('mapSlackReminders keeps the time of one-off reminders only', () => {
  const items = mapSlackReminders([
    { id: 'Rm1', text: 'Call the bank', time: 1_800_000_000 },
    { id: 'Rm2', text: 'Standup', recurring: true },
    { id: 'Rm3', text: 'Old one', time: 1_700_000_000, complete_ts: 1_700_000_100 },
  ]);
  expect(items.map((item) => [item.key, item.dueAt != null, item.done])).toEqual([
    ['reminder:Rm1', true, false],
    ['reminder:Rm2', false, false],
    ['reminder:Rm3', true, true],
  ]);
});

test('parentsFirst puts a picked parent before its subtasks', () => {
  const base = { source: 'list' as const, sourceName: 'L', done: false, dueAt: null, url: null };
  const ordered = parentsFirst([
    { ...base, key: 'child', title: 'c', parentKey: 'parent' },
    { ...base, key: 'parent', title: 'p', parentKey: null },
    { ...base, key: 'orphan', title: 'o', parentKey: 'missing' },
  ]);
  expect(ordered.map((item) => item.key)).toEqual(['parent', 'orphan', 'child']);
});
