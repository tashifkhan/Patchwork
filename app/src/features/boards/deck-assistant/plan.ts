import type { DeckBoardDetail, DeckCard } from '@/api/types';
import { formatRelativeDue } from '@/lib/format';

/**
 * The Deck board assistant's plan: what the AI proposes for one Nextcloud
 * Deck board, checked against its columns (stacks) and cards. Cards go to
 * the model as "C<card id>", which stays the same across reloads.
 */

export type DeckAction =
  | { type: 'create_card'; title: string; description?: string; stack: number; due?: string }
  | { type: 'update_card'; ref: string; title?: string; description?: string; due?: string | null }
  | { type: 'move_card'; refs: string[]; stack: number; position: 'top' | 'bottom' }
  | { type: 'delete_card'; refs: string[] }
  | { type: 'create_stack'; title: string }
  | { type: 'rename_stack'; stack: number; title: string }
  | { type: 'open'; refs: string[] };

export interface DeckContextCard {
  ref: string;
  id: number;
  stackId: number;
  stack: string;
  title: string;
  description: string;
  due: string | null;
  labels: string[];
  assignees: string[];
  /** Position in its column. */
  order: number;
}

export interface DeckAssistantContext {
  boardId: number;
  boardTitle: string;
  stacks: { id: number; title: string }[];
  cards: DeckContextCard[];
  byRef: Map<string, DeckContextCard>;
}

export function deckAssistantContext(boardId: number, boardTitle: string, detail: DeckBoardDetail): DeckAssistantContext {
  const stacks = detail.stacks
    .filter((stack) => typeof stack.id === 'number')
    .map((stack) => ({ id: stack.id as number, title: stack.title ?? `Column ${stack.id}` }));
  const cards: DeckContextCard[] = [];
  for (const stack of detail.stacks) {
    if (typeof stack.id !== 'number') continue;
    (stack.cards ?? []).forEach((card: DeckCard, order) => {
      if (typeof card.id !== 'number' || card.archived === true) return;
      cards.push({
        ref: `C${card.id}`,
        id: card.id,
        stackId: stack.id as number,
        stack: stack.title ?? '',
        title: card.title ?? `Card ${card.id}`,
        description: typeof card.description === 'string' ? card.description : '',
        due: card.duedate ?? null,
        labels: (card.labels ?? []).map((label) => label.title ?? '').filter(Boolean),
        assignees: (card.assignedUsers ?? []).map((user) => user.participant?.displayname ?? '').filter(Boolean),
        order,
      });
    });
  }
  return { boardId, boardTitle, stacks, cards, byRef: new Map(cards.map((card) => [card.ref, card])) };
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function normalizeCardRef(value: unknown, context: Pick<DeckAssistantContext, 'byRef'>): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const raw = String(value).trim().toUpperCase().replace(/^#/, '');
  const ref = /^\d+$/.test(raw) ? `C${raw}` : raw;
  return context.byRef.has(ref) ? ref : null;
}

function refList(value: unknown, context: Pick<DeckAssistantContext, 'byRef'>): string[] {
  const raw = Array.isArray(value) ? value : value == null ? [] : [value];
  return [...new Set(raw.map((item) => normalizeCardRef(item, context)).filter((ref): ref is string => ref != null))];
}

/** A column by id or by name, ignoring case and spaces. */
export function matchStack(value: unknown, stacks: DeckAssistantContext['stacks']): number | undefined {
  const raw = text(value) ?? (typeof value === 'number' ? String(value) : undefined);
  if (!raw) return undefined;
  const byId = stacks.find((stack) => String(stack.id) === raw);
  if (byId) return byId.id;
  const lower = raw.toLowerCase().replace(/\s+/g, '');
  return stacks.find((stack) => stack.title.toLowerCase().replace(/\s+/g, '') === lower)?.id;
}

/** "YYYY-MM-DD" (end of that day) or a local "YYYY-MM-DDTHH:mm", as Deck's ISO due date; null clears. */
export function readDue(value: unknown): string | null | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  if (['none', 'null', 'clear', 'remove'].includes(raw.toLowerCase())) return null;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), 23, 59).toISOString();
  const local = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(raw);
  if (local) {
    const [, y, m, d, hh, mm] = local.map(Number);
    return new Date(y, m - 1, d, hh, mm).toISOString();
  }
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function parseDeckActions(raw: unknown[], context: DeckAssistantContext): { actions: DeckAction[]; dropped: string[] } {
  const actions: DeckAction[] = [];
  const dropped: string[] = [];
  for (const item of raw) {
    const result = parseAction(item, context);
    if (typeof result === 'string') dropped.push(result);
    else if (result) actions.push(result);
  }
  return { actions, dropped };
}

function parseAction(value: unknown, context: DeckAssistantContext): DeckAction | string | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  switch (item.type) {
    case 'create_card': {
      const title = text(item.title);
      if (!title) return 'A new card had no title.';
      const wanted = item.stack ?? item.column;
      const stack = wanted == null ? context.stacks[0]?.id : matchStack(wanted, context.stacks);
      if (stack == null) return wanted == null ? 'This board has no columns yet.' : `There is no "${String(wanted)}" column.`;
      return { type: 'create_card', title, description: text(item.description), stack, due: readDue(item.due) ?? undefined };
    }
    case 'update_card': {
      const ref = normalizeCardRef(item.ref, context);
      if (!ref) return null;
      const action: DeckAction = { type: 'update_card', ref, title: text(item.title), description: text(item.description), due: readDue(item.due) };
      const changes = Object.entries(action).filter(([name, change]) => name !== 'type' && name !== 'ref' && change !== undefined);
      return changes.length ? action : null;
    }
    case 'move_card': {
      const refs = refList(item.refs ?? item.ref, context);
      const wanted = item.stack ?? item.column;
      const stack = matchStack(wanted, context.stacks);
      if (!refs.length) return null;
      if (stack == null) return `There is no "${String(wanted ?? '')}" column on this board.`;
      return { type: 'move_card', refs, stack, position: item.position === 'top' ? 'top' : 'bottom' };
    }
    case 'delete_card': {
      const refs = refList(item.refs ?? item.ref, context);
      return refs.length ? { type: 'delete_card', refs } : null;
    }
    case 'create_stack': {
      const title = text(item.title);
      if (!title) return 'A new column had no name.';
      if (matchStack(title, context.stacks) != null) return `There is already a "${title}" column.`;
      return { type: 'create_stack', title };
    }
    case 'rename_stack': {
      const stack = matchStack(item.stack ?? item.column, context.stacks);
      const title = text(item.title);
      if (stack == null || !title) return 'A column rename was missing the column or the new name.';
      return { type: 'rename_stack', stack, title };
    }
    case 'open': {
      const refs = refList(item.refs ?? item.ref, context);
      return refs.length ? { type: 'open', refs } : null;
    }
    default:
      return typeof item.type === 'string' ? `Patchwork can't do "${item.type}" on Deck yet.` : null;
  }
}

export function deckActionRefs(action: DeckAction): string[] {
  switch (action.type) {
    case 'update_card':
      return [action.ref];
    case 'move_card':
    case 'open':
      return action.refs;
    default:
      return [];
  }
}

export type DeckActionIcon = 'card-plus-outline' | 'pencil-outline' | 'arrow-right-bold-box-outline' | 'delete-outline' | 'view-column-outline' | 'rename-box' | 'open-in-app';

export function describeDeckAction(
  action: DeckAction,
  context: Pick<DeckAssistantContext, 'byRef' | 'stacks'>
): { icon: DeckActionIcon; title: string; detail?: string; danger?: boolean } {
  const name = (ref: string) => context.byRef.get(ref)?.title ?? ref;
  const list = (refs: string[]) =>
    refs.length <= 3 ? refs.map(name).join(', ') : `${refs.slice(0, 2).map(name).join(', ')} and ${refs.length - 2} more`;
  const stack = (id: number) => context.stacks.find((candidate) => candidate.id === id)?.title ?? 'a column';
  const due = (iso: string) => formatRelativeDue(iso).label || iso;
  switch (action.type) {
    case 'create_card':
      return { icon: 'card-plus-outline', title: `Add "${action.title}"`, detail: [`in ${stack(action.stack)}`, action.due ? `due ${due(action.due)}` : undefined, action.description ? 'with a description' : undefined].filter(Boolean).join(' · ') };
    case 'update_card':
      return {
        icon: 'pencil-outline',
        title: `Edit "${name(action.ref)}"`,
        detail: [
          action.title ? `rename to "${action.title}"` : undefined,
          action.description ? 'new description' : undefined,
          action.due === null ? 'clear the due date' : action.due ? `due ${due(action.due)}` : undefined,
        ]
          .filter(Boolean)
          .join(', '),
      };
    case 'move_card':
      return { icon: 'arrow-right-bold-box-outline', title: `Move to ${stack(action.stack)}`, detail: list(action.refs) };
    case 'delete_card':
      return {
        icon: 'delete-outline',
        title: action.refs.length === 1 ? `Delete "${name(action.refs[0])}"` : `Delete ${action.refs.length} cards`,
        detail: action.refs.length === 1 ? "Deck can't bring it back." : `${list(action.refs)}. Deck can't bring them back.`,
        danger: true,
      };
    case 'create_stack':
      return { icon: 'view-column-outline', title: `New column "${action.title}"` };
    case 'rename_stack':
      return { icon: 'rename-box', title: `Rename ${stack(action.stack)}`, detail: `to "${action.title}"` };
    case 'open':
      return { icon: 'open-in-app', title: action.refs.length === 1 ? 'Open it' : `Open ${action.refs.length} cards`, detail: list(action.refs) };
  }
}
