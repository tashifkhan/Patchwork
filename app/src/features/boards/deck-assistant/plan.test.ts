import { describe, expect, it } from 'bun:test';

import type { DeckBoardDetail } from '@/api/types';
import { buildAssistantPrompt, runAssistantLoop } from '@/features/assistant/engine';

import { deckDomain, type DeckEnv } from './domain';
import { deckAssistantContext, describeDeckAction, parseDeckActions, readDue } from './plan';

const detail: DeckBoardDetail = {
  board_id: 3,
  stacks: [
    {
      id: 10,
      title: 'To do',
      cards: [
        { id: 101, title: 'Write landing copy', description: 'Hero, pricing, FAQ', labels: [{ title: 'web' }], duedate: new Date(2026, 11, 20, 12).toISOString() },
        { id: 102, title: 'Old idea', archived: true },
      ],
    },
    { id: 11, title: 'Doing', cards: [{ id: 103, title: 'Fix signup email', assignedUsers: [{ participant: { displayname: 'Priya' } }] }] },
    { id: 12, title: 'Done', cards: [] },
  ],
};
const context = deckAssistantContext(3, 'Website', detail);
const env: DeckEnv = { context, now: new Date(2026, 11, 22, 10) };
const tool = (name: string) => deckDomain.tools.find((candidate) => candidate.name === name)!;

describe('Deck assistant', () => {
  it('indexes live cards by card id and skips archived ones', () => {
    expect(context.cards.map((card) => card.ref)).toEqual(['C101', 'C103']);
    expect(context.byRef.get('C103')?.assignees).toEqual(['Priya']);
  });

  it('sends the board shape and overdue cards, not every card', () => {
    const prompt = buildAssistantPrompt({
      domain: deckDomain, env, timeContext: 'now', request: 'hi', attached: [], history: [], current: [], lookups: [], final: false,
    });
    expect(prompt).toContain('To do | 1; Doing | 1; Done | 0');
    expect(prompt).toContain('C101 | Write landing copy');
    expect(prompt).not.toContain('Fix signup email');
  });

  it('finds cards through tools', async () => {
    expect(await tool('find_cards').run({ query: 'pricing' }, env)).toContain('C101');
    expect(await tool('cards_in').run({ column: 'doing' }, env)).toContain('C103 | Fix signup email');
    expect(await tool('cards_where').run({ assignee: 'priya' }, env)).toContain('C103');
    expect(await tool('cards_in').run({ column: 'Later' }, env)).toContain('No column called "Later"');
    expect(await tool('get_cards').run({ refs: ['101'] }, env)).toContain('#web');
  });

  it('checks actions against the board', () => {
    const plan = parseDeckActions(
      [
        { type: 'create_card', title: 'Ship it', stack: 'done', due: '2026-12-24' },
        { type: 'create_card', title: 'Somewhere' },
        { type: 'move_card', refs: ['c101', 'C999'], stack: 'Doing', position: 'top' },
        { type: 'move_card', refs: ['C103'], stack: 'Later' },
        { type: 'update_card', ref: 'C101', due: 'none' },
        { type: 'create_stack', title: 'doing' },
        { type: 'label_card' },
      ],
      context
    );
    expect(plan.actions).toEqual([
      expect.objectContaining({ type: 'create_card', title: 'Ship it', stack: 12 }),
      expect.objectContaining({ type: 'create_card', title: 'Somewhere', stack: 10 }),
      { type: 'move_card', refs: ['C101'], stack: 11, position: 'top' },
      { type: 'update_card', ref: 'C101', title: undefined, description: undefined, due: null },
    ]);
    expect(plan.dropped).toEqual([
      'There is no "Later" column on this board.',
      'There is already a "doing" column.',
      'Patchwork can\'t do "label_card" on Deck yet.',
    ]);
    expect(new Date(readDue('2026-12-24')!).getHours()).toBe(23);
    expect(describeDeckAction({ type: 'delete_card', refs: ['C101'] }, context)).toMatchObject({ danger: true, title: 'Delete "Write landing copy"' });
  });
});

it('looks up archived work before answering "historically ?" in the same chat', async () => {
  const calls: number[] = [];
  const result = await runAssistantLoop<DeckEnv>({
    domain: deckDomain,
    env: {
      ...env,
      history: async (boardId) => {
        calls.push(boardId);
        return { archived: [{ title: 'Done', cards: [{ id: 102, title: 'Old idea' }] }], deleted: null };
      },
    },
    request: { text: 'historically ?' },
    timeContext: 'now',
    attached: [],
    current: [],
    history: [{ request: 'What is this board about?', reply: 'Mostly signup.' }],
    generate: async (prompt) => {
      expect(prompt).toContain('What is this board about?');
      expect(prompt).toContain('archived | Old idea');
      expect(prompt).toContain('Trash: unavailable');
      return JSON.stringify({ reply: 'Old idea was archived.' });
    },
  });
  expect(calls).toEqual([3]);
  expect(result.lookups[0].call.tool).toBe('history');
  expect(parseDeckActions([{ type: 'delete_card', refs: ['C102'] }], context).actions).toEqual([]);
});

it('keeps deleted cards searchable when the archive fails and rejects unrelated activity refs', async () => {
  const source: DeckEnv = {
    ...env,
    history: async () => ({ archived: null, deleted: [{ title: 'Old experiment' }, { title: 'Pricing' }] }),
    activity: async () => { throw new Error('Unexpected activity request'); },
  };
  const result = await tool('history').run({ query: 'pricing' }, source);
  expect(result).toContain('Archive: unavailable');
  expect(result).toContain('deleted | Pricing');
  expect(result).not.toContain('experiment');
  expect(await tool('deck_activity').run({ ref: 'C900' }, source)).toContain('Unknown card');
});
