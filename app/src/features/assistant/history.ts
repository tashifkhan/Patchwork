import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ChangeRecord, ChatPlace, ChatTurn, Conversation } from './types';

/**
 * Everything the assistants did, kept on this device only. Each conversation
 * is its own record, with a small index for the history list, so saving one
 * reply never rewrites the rest.
 *
 * What is kept: requests, replies, what was looked up and every change with
 * its outcome. Look-up results, photos and recordings are not.
 */

const INDEX_KEY = 'patchwork.assistant.index.v1';
const CHAT_PREFIX = 'patchwork.assistant.chat.v1.';
export const MAX_CONVERSATIONS = 200;

export interface ConversationSummary extends ChatPlace {
  id: string;
  updatedAt: number;
  /** The first request, for the row's title. */
  request: string;
  /** The last reply. */
  reply: string;
  turns: number;
  applied: number;
  failed: number;
  /** Changes in the last plan nobody applied. */
  waiting: number;
}

interface SavedConversation extends ChatPlace {
  id: string;
  createdAt: number;
  updatedAt: number;
  turns: ChatTurn[];
}

/** The plan under the last reply, as it is remembered. */
export function changesOf(conversation: Pick<Conversation, 'staged' | 'looks' | 'applied'>): ChangeRecord[] {
  return conversation.staged.map((entry) => ({
    ...(conversation.looks[entry.id] ?? { icon: 'pencil-outline', title: 'Change' }),
    status: entry.status === 'done' ? 'done' : entry.status === 'failed' ? 'failed' : conversation.applied ? 'skipped' : 'waiting',
    ...(entry.result ? { result: entry.result } : {}),
  }));
}

/** Every turn with its changes, the current plan folded into the last one. */
export function settledTurns(conversation: Conversation): ChatTurn[] {
  if (!conversation.staged.length || !conversation.turns.length) return conversation.turns;
  const last = conversation.turns.length - 1;
  return conversation.turns.map((turn, index) => (index === last ? { ...turn, changes: changesOf(conversation) } : turn));
}

/** Strip what isn't kept, and add a request that is still being worked on. */
export function toSaved(conversation: Conversation): SavedConversation {
  const { id, key, scope, title, subtitle, href, createdAt, updatedAt, sent } = conversation;
  const turns = settledTurns(conversation).map(({ image, ...turn }) => ({
    ...turn,
    ...(image ? { hadImage: true } : {}),
    lookups: turn.lookups.map(({ call }) => ({ call, result: '' })),
  }));
  // If the app closes before the answer, the history still shows the question.
  if (sent) {
    turns.push({
      id: `turn-${updatedAt}`,
      at: updatedAt,
      request: sent.text,
      voice: sent.voice,
      ...(sent.image ? { hadImage: true } : {}),
      attached: sent.attached,
      reply: 'Patchwork closed before this finished.',
      dropped: [],
      lookups: [],
      unfinished: true,
    });
  }
  return { id, key, scope, title, subtitle, href, createdAt, updatedAt, turns };
}

export function fromSaved(saved: SavedConversation): Conversation {
  return {
    ...saved,
    staged: [],
    looks: {},
    applied: false,
    phase: 'idle',
    sent: null,
    live: [],
    planImage: null,
    error: null,
    returned: null,
    unseen: false,
  };
}

export function summarize(saved: SavedConversation): ConversationSummary {
  const { id, key, scope, title, subtitle, href, updatedAt, turns } = saved;
  const count = (status: ChangeRecord['status']) =>
    turns.reduce((sum, turn) => sum + (turn.changes?.filter((change) => change.status === status).length ?? 0), 0);
  return {
    id,
    key,
    scope,
    title,
    subtitle,
    href,
    updatedAt,
    request: turns[0]?.request || 'Photo',
    reply: turns.at(-1)?.reply ?? '',
    turns: turns.length,
    applied: count('done'),
    failed: count('failed'),
    waiting: turns.at(-1)?.changes?.filter((change) => change.status === 'waiting').length ?? 0,
  };
}

let writing: Promise<unknown> = Promise.resolve();

/** One write at a time: each reads the index the last one wrote. */
function queued<T>(work: () => Promise<T>): Promise<T> {
  const run = writing.then(work);
  writing = run.catch(() => {});
  return run;
}

async function readIndex(): Promise<ConversationSummary[]> {
  const raw = await AsyncStorage.getItem(INDEX_KEY);
  // A failed read throws, so nothing is overwritten. A damaged index starts over.
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as ConversationSummary[]) : [];
  } catch {
    return [];
  }
}

export function loadIndex() {
  return queued(readIndex);
}

/** Save one conversation. Resolves to the new index, newest first. */
export function saveConversation(conversation: Conversation): Promise<ConversationSummary[]> {
  // Taken now, not when the write gets its turn.
  const saved = toSaved(conversation);
  return queued(async () => {
    const all = [summarize(saved), ...(await readIndex()).filter((entry) => entry.id !== saved.id)].sort((a, b) => b.updatedAt - a.updatedAt);
    const kept = all.slice(0, MAX_CONVERSATIONS);
    await AsyncStorage.multiSet([
      [CHAT_PREFIX + saved.id, JSON.stringify(saved)],
      [INDEX_KEY, JSON.stringify(kept)],
    ]);
    const dropped = all.slice(MAX_CONVERSATIONS).map((entry) => CHAT_PREFIX + entry.id);
    if (dropped.length) await AsyncStorage.multiRemove(dropped);
    return kept;
  });
}

export function readConversation(id: string): Promise<Conversation | null> {
  return queued(async () => {
    const raw = await AsyncStorage.getItem(CHAT_PREFIX + id);
    return raw ? fromSaved(JSON.parse(raw) as SavedConversation) : null;
  });
}

/** Delete the conversations `match` picks. Resolves to the new index. */
export function deleteConversations(match: (entry: ConversationSummary) => boolean): Promise<ConversationSummary[]> {
  return queued(async () => {
    const all = await readIndex();
    const gone = all.filter(match);
    const kept = all.filter((entry) => !gone.includes(entry));
    await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(kept));
    if (gone.length) await AsyncStorage.multiRemove(gone.map((entry) => CHAT_PREFIX + entry.id));
    return kept;
  });
}
