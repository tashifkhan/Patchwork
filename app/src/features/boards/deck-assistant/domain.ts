import type { fetchDeckActivity, fetchDeckHistory } from '@/api/deck';
import { arg, rows, score, words, type AssistantDomain, type LookupTool } from '@/features/assistant/engine';
import { RANGE_HINT, inRange, readRange, stamp } from '@/features/assistant/ranges';

import { normalizeCardRef, type DeckAssistantContext, type DeckContextCard } from './plan';

export interface DeckEnv {
  context: DeckAssistantContext;
  now?: Date;
  history?: typeof fetchDeckHistory;
  activity?: typeof fetchDeckActivity;
}

const ROWS = 25;

export function cardRow(card: DeckContextCard): (string | undefined | false)[] {
  return [
    card.ref,
    card.title,
    card.stack,
    card.due ? `due ${stamp(card.due)}` : undefined,
    card.labels.length ? card.labels.map((label) => `#${label}`).join(' ') : undefined,
    card.assignees.length ? `@${card.assignees.join(' @')}` : undefined,
    card.description ? 'has description' : undefined,
  ];
}

function stackFilter(args: Record<string, unknown>, env: DeckEnv): ((card: DeckContextCard) => boolean) | string {
  const wanted = arg.text(args, 'column');
  if (!wanted) return () => true;
  const lower = wanted.toLowerCase().replace(/\s+/g, '');
  const stack = env.context.stacks.find((candidate) => candidate.title.toLowerCase().replace(/\s+/g, '') === lower);
  if (!stack) return `No column called "${wanted}". Columns: ${env.context.stacks.map((candidate) => candidate.title).join(', ')}`;
  return (card) => card.stackId === stack.id;
}

const tools: LookupTool<DeckEnv>[] = [
  {
    name: 'history',
    args: `query?: string, range?: ${RANGE_HINT}, offset?: number, limit?: number`,
    about: 'Archived cards and retained deleted cards on this board. Range uses last modification or deletion. Compare with live cards for historical themes. Read only.',
    async run(args, env) {
      if (!env.history) return 'Deck history unavailable.';
      const rangeText = arg.text(args, 'range');
      const range = readRange(rangeText, env.now);
      if (rangeText && !range) return `Unknown range. Use ${RANGE_HINT}.`;
      const { archived, deleted } = await env.history(env.context.boardId);
      const query = words(arg.text(args, 'query') ?? '');
      const cards = [
        ...(deleted ?? []).map((card) => ({ card, state: 'deleted', stack: '' })),
        ...(archived ?? []).flatMap((stack) => (stack.cards ?? []).map((card) => ({ card, state: 'archived', stack: stack.title }))),
      ].map((entry) => {
        const seconds = Number(entry.state === 'deleted' ? entry.card.deletedAt : entry.card.lastModified);
        const time = seconds > 0 && seconds < 1e11 ? seconds * 1000 : 0;
        return { ...entry, time };
      }).filter(({ time }) => !range || (time && inRange(new Date(time), range)))
        .sort((a, b) => b.time - a.time)
        .filter(({ card }) => score(`${card.title} ${card.description ?? ''} ${card.labels?.map((label) => label.title).join(' ') ?? ''}`, query));
      const offset = arg.number(args, 'offset', 0, cards.length);
      const limit = arg.number(args, 'limit', 30, 60);
      const page = cards.slice(offset, offset + limit).map(({ card, state, stack, time }) => {
        const date = time ? stamp(new Date(time).toISOString()) : undefined;
        return [state, card.title, stack, card.labels?.map((label) => label.title).join(', '), date && `${state === 'deleted' ? 'deleted' : 'modified'} ${date}`];
      });
      return [
        `Archive: ${archived ? 'available' : 'unavailable'}. Trash: ${deleted ? 'available' : 'unavailable'}. ${cards.length} matches, offset ${offset}.`,
        rows(page, cards.length - offset, limit),
      ].join('\n');
    },
  },
  {
    name: 'deck_activity',
    args: 'ref?: string',
    about: 'Up to 50 retained Nextcloud events. Give a live card ref for its changes, omit for board events.',
    async run(args, env) {
      if (!env.activity) return 'Deck activity unavailable.';
      const ref = normalizeCardRef(args.ref, env.context);
      if (args.ref != null && !ref) return 'Unknown card on this board.';
      const events = await env.activity(env.context.boardId, ref ? env.context.byRef.get(ref)?.id : undefined);
      return rows(events.map((event) => [stamp(event.datetime), event.subject]), events.length, 50);
    },
  },
  {
    name: 'find_cards',
    args: 'query: string, column?: string, limit?: number',
    about: 'cards whose title, description or labels match the words, best first.',
    run(args, env) {
      const inStack = stackFilter(args, env);
      if (typeof inStack === 'string') return inStack;
      const query = words(arg.text(args, 'query') ?? '');
      const found = env.context.cards
        .filter(inStack)
        .map((card) => ({ card, score: score(`${card.title} ${card.description} ${card.labels.join(' ')}`, query) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
      return rows(found.map((entry) => cardRow(entry.card)), found.length, arg.number(args, 'limit', ROWS, 60));
    },
  },
  {
    name: 'cards_in',
    args: 'column: string, limit?: number',
    about: 'cards in one column, top to bottom.',
    run(args, env) {
      const inStack = stackFilter(args, env);
      if (typeof inStack === 'string') return inStack;
      const found = env.context.cards.filter(inStack).sort((a, b) => a.order - b.order);
      return rows(found.map(cardRow), found.length, arg.number(args, 'limit', 40, 80));
    },
  },
  {
    name: 'cards_where',
    args: `label?: string, assignee?: string, due?: ${RANGE_HINT}, limit?: number`,
    about: 'cards matching every filter given.',
    run(args, env) {
      const label = arg.text(args, 'label')?.replace(/^#/, '').toLowerCase();
      const assignee = arg.text(args, 'assignee')?.toLowerCase();
      const dueText = arg.text(args, 'due');
      const due = dueText ? readRange(dueText, env.now) : null;
      if (dueText && !due) return `Unknown range. Use ${RANGE_HINT}.`;
      const found = env.context.cards.filter(
        (card) =>
          (!label || card.labels.some((candidate) => candidate.toLowerCase() === label)) &&
          (!assignee || card.assignees.some((candidate) => candidate.toLowerCase().includes(assignee))) &&
          (!due || (!!card.due && inRange(new Date(card.due), due)))
      );
      return rows(found.map(cardRow), found.length, arg.number(args, 'limit', 40, 80));
    },
  },
  {
    name: 'get_cards',
    args: 'refs: string[]',
    about: 'up to 8 cards with their full descriptions.',
    run(args, env) {
      const raw = Array.isArray(args.refs) ? args.refs : [args.refs ?? args.ref];
      return raw
        .slice(0, 8)
        .map((value) => {
          const ref = normalizeCardRef(value, env.context);
          const card = ref ? env.context.byRef.get(ref) : undefined;
          if (!card) return `${String(value)}: not found`;
          const description = card.description.trim();
          return `${cardRow(card).filter(Boolean).join(' | ')}\ndescription: ${description ? (description.length > 1200 ? `${description.slice(0, 1200)}…` : description) : '(none)'}`;
        })
        .join('\n\n');
    },
  },
];

function map(env: DeckEnv): string {
  const { context } = env;
  const now = env.now ?? new Date();
  const labels = new Map<string, number>();
  const people = new Set<string>();
  for (const card of context.cards) {
    for (const label of card.labels) labels.set(label, (labels.get(label) ?? 0) + 1);
    for (const person of card.assignees) people.add(person);
  }
  const overdue = context.cards.filter((card) => card.due && new Date(card.due) < now);
  return [
    `Board: ${JSON.stringify(context.boardTitle)} on Nextcloud Deck. ${context.cards.length} live cards. Use history for archives and trash, deck_activity for changes.`,
    `Columns in order (name | cards): ${context.stacks.map((stack) => `${stack.title} | ${context.cards.filter((card) => card.stackId === stack.id).length}`).join('; ') || 'none yet'}`,
    labels.size ? `Labels: ${[...labels].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([label]) => `#${label}`).join(' ')}` : '',
    people.size ? `People: ${[...people].join(', ')}` : '',
    overdue.length ? `Overdue:\n${rows(overdue.map(cardRow), overdue.length, 10)}` : 'Nothing is overdue.',
  ]
    .filter(Boolean)
    .join('\n');
}

export const deckDomain: AssistantDomain<DeckEnv> = {
  role: 'the Deck board assistant in Patchwork, a mobile app for Nextcloud Deck kanban boards. You work on one board',
  map,
  tools,
  actions: `    {"type": "create_card", "title": "string", "description": "markdown or null", "stack": "a column name or null for the first column", "due": "YYYY-MM-DD, YYYY-MM-DDTHH:mm or null"},
    {"type": "update_card", "ref": "C12", "title": "string or null", "description": "markdown or null", "due": "date, \\"none\\" to clear, or null"},
    {"type": "move_card", "refs": ["C12"], "stack": "a column name", "position": "top|bottom"},
    {"type": "delete_card", "refs": ["C12"]},
    {"type": "create_stack", "title": "string"},
    {"type": "rename_stack", "stack": "a column name", "title": "new name"},
    {"type": "open", "refs": ["C12"]}`,
  rules: `- Columns are Deck stacks. Use their names exactly as the summary lists them.
- "Move X to Done" is move_card. "Add a column" is create_stack.
- Deck can't set labels or assignees from Patchwork yet. Say so in "reply" if asked.
- One action can cover many refs (move_card, delete_card, open).
- Only delete when the user clearly says delete or remove. Deck can't bring deleted cards back.`,
};
