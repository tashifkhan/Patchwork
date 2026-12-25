import { fetchDeckActivity, fetchDeckHistory, createDeckCard, createDeckStack, deleteDeckCard, reorderDeckCard, updateDeckCard, updateDeckStack } from '@/api/deck';
import { generateAssistantJson, localTimeContext, readAudioAttachment, readImageAttachment } from '@/features/ai/generate-tasks';
import { runAssistantLoop, type AssistantTurn, type LookupRecord } from '@/features/assistant/engine';

import { cardRow, deckDomain, type DeckEnv } from './domain';
import { deckActionRefs, parseDeckActions, type DeckAction, type DeckAssistantContext, type DeckContextCard } from './plan';

export interface StagedDeckAction {
  id: string;
  action: DeckAction;
  enabled: boolean;
  problem?: string;
  status: 'idle' | 'running' | 'done' | 'failed';
  result?: string;
  /** Cards created or changed, to open afterwards. */
  touched?: { id: number; stackId: number }[];
}

let nextId = 0;
const stagedId = () => `deck-act-${Date.now().toString(36)}-${(nextId += 1)}`;

export function describeAttachedCard(card: DeckContextCard): string {
  const description = card.description.trim();
  return [cardRow(card).filter(Boolean).join(' | '), description ? `  description: ${description.length > 800 ? `${description.slice(0, 800)}…` : description}` : '']
    .filter(Boolean)
    .join('\n');
}

export async function askDeckAssistant(input: {
  env: DeckEnv;
  request: { text: string; image?: { uri: string; mimeType: string } } | { audioUri: string; mimeType: string };
  attached: string[];
  history: AssistantTurn[];
  current: DeckAction[];
  instructions?: string;
  onLookup?: (record: LookupRecord) => void;
  signal?: AbortSignal;
}): Promise<{ transcript: string; reply: string; actions: StagedDeckAction[]; dropped: string[]; lookups: LookupRecord[] }> {
  const voice = 'audioUri' in input.request;
  const media =
    'audioUri' in input.request
      ? await readAudioAttachment(input.request.audioUri, input.request.mimeType)
      : input.request.image
        ? await readImageAttachment(input.request.image.uri, input.request.image.mimeType)
        : undefined;
  const result = await runAssistantLoop({
    domain: deckDomain,
    env: { ...input.env, history: fetchDeckHistory, activity: fetchDeckActivity },
    timeContext: localTimeContext(),
    request: 'text' in input.request ? { text: input.request.text, image: !!input.request.image } : { voice: true },
    attached: input.attached,
    history: input.history,
    current: input.current,
    instructions: input.instructions,
    onLookup: input.onLookup,
    signal: input.signal,
    generate: (prompt, round) => generateAssistantJson(prompt, voice && round > 0 ? undefined : media, input.signal),
  });
  if (voice && !result.transcript) return { transcript: '', reply: '', actions: [], dropped: [], lookups: result.lookups };
  const plan = parseDeckActions(result.actions, input.env.context);
  return {
    transcript: result.transcript,
    reply: result.reply,
    actions: plan.actions.map((action) => ({ id: stagedId(), action, enabled: true, status: 'idle' })),
    dropped: plan.dropped,
    lookups: result.lookups,
  };
}

export async function runDeckAction(context: DeckAssistantContext, staged: StagedDeckAction): Promise<{ result: string; touched: { id: number; stackId: number }[] }> {
  const { action } = staged;
  const boardId = context.boardId;
  const card = (ref: string) => {
    const found = context.byRef.get(ref);
    if (!found) throw new Error(`${ref} is no longer on the board.`);
    return found;
  };
  const each = async (refs: string[], work: (current: DeckContextCard) => Promise<unknown>) => {
    const failures: string[] = [];
    for (const ref of refs) {
      try {
        await work(card(ref));
      } catch (error) {
        failures.push(`${context.byRef.get(ref)?.title ?? ref}: ${error instanceof Error ? error.message : 'failed'}`);
      }
    }
    if (failures.length) {
      throw new Error(failures.length === refs.length ? failures.join(' ') : `${refs.length - failures.length} of ${refs.length} done. ${failures.join(' ')}`);
    }
  };
  switch (action.type) {
    case 'create_card': {
      const created = await createDeckCard({ board_id: boardId, stack_id: action.stack, title: action.title, description: action.description, duedate: action.due ?? null });
      return { result: 'Added', touched: typeof created.id === 'number' ? [{ id: created.id, stackId: action.stack }] : [] };
    }
    case 'update_card': {
      const current = card(action.ref);
      await updateDeckCard({
        board_id: boardId,
        stack_id: current.stackId,
        card_id: current.id,
        title: action.title ?? current.title,
        ...(action.description !== undefined ? { description: action.description } : {}),
        // Deck's update clears any due date it isn't given, so keep the current one.
        duedate: action.due !== undefined ? action.due : current.due,
      });
      return { result: 'Updated', touched: [{ id: current.id, stackId: current.stackId }] };
    }
    case 'move_card': {
      const touched: { id: number; stackId: number }[] = [];
      let bottom = context.cards.filter((candidate) => candidate.stackId === action.stack).length;
      await each(action.refs, async (current) => {
        await reorderDeckCard({
          board_id: boardId,
          stack_id: current.stackId,
          card_id: current.id,
          target_stack_id: action.stack,
          order: action.position === 'top' ? 0 : bottom++,
        });
        touched.push({ id: current.id, stackId: action.stack });
      });
      return { result: `Moved to ${context.stacks.find((stack) => stack.id === action.stack)?.title ?? 'the column'}`, touched };
    }
    case 'delete_card':
      await each(action.refs, (current) => deleteDeckCard({ board_id: boardId, stack_id: current.stackId, card_id: current.id }));
      return { result: 'Deleted', touched: [] };
    case 'create_stack':
      await createDeckStack({ board_id: boardId, title: action.title, order: context.stacks.length });
      return { result: 'Column added', touched: [] };
    case 'rename_stack': {
      const order = context.stacks.findIndex((stack) => stack.id === action.stack);
      await updateDeckStack({ board_id: boardId, stack_id: action.stack, title: action.title, order: Math.max(0, order) });
      return { result: 'Renamed', touched: [] };
    }
    case 'open':
      return { result: 'Opened', touched: deckActionRefs(action).map((ref) => ({ id: card(ref).id, stackId: card(ref).stackId })) };
  }
}
