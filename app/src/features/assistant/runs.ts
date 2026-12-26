import { useMemo } from 'react';
import { create } from 'zustand';

import { ApiError } from '@/api/error';
import { SLOW_DICTATION_MESSAGE, isNetworkError } from '@/features/sync/connectivity';
import { appIsOpen, runInBackground } from '@/lib/background-work';
import { haptics } from '@/lib/haptics';
import { notifyNow } from '@/lib/notifications';
import { randomUuid } from '@/lib/uuid';

import { describeLookup } from './engine';
import { deleteConversations, fromSaved, loadIndex, readConversation, saveConversation, settledTurns, type ConversationSummary } from './history';
import type { AskInput, AssistantAdapter, ChatPlace, Conversation, Snapshot, StagedBase } from './types';

/**
 * Where assistant conversations live. A run belongs to this store and not to
 * the chat screen, so going back doesn't lose it: the reply, the plan and
 * what was applied are all here when the chat opens again.
 */

interface AssistantState {
  /** Conversations in memory, by id. */
  conversations: Record<string, Conversation>;
  /** The conversation each chat screen shows, by `ChatPlace.key`. */
  active: Record<string, string>;
  /** The conversation on screen, if any. */
  viewing: string | null;
  /** The history list, newest first. Null until it has been read. */
  history: ConversationSummary[] | null;
}

export const useAssistantStore = create<AssistantState>(() => ({ conversations: {}, active: {}, viewing: null, history: null }));

const { getState, setState } = useAssistantStore;
const aborts = new Map<string, AbortController>();
const snapshots = new Map<string, Snapshot<unknown>>();

/** The data a conversation's waiting plan was made against (see `Snapshot`). */
export function snapshotOf<T>(id: string): Snapshot<T> {
  let snapshot = snapshots.get(id);
  if (!snapshot) snapshots.set(id, (snapshot = { current: null }));
  return snapshot as Snapshot<T>;
}

function patch(id: string, change: Partial<Conversation> | ((current: Conversation) => Partial<Conversation>)) {
  setState((state) => {
    const current = state.conversations[id];
    if (!current) return state;
    return { conversations: { ...state.conversations, [id]: { ...current, ...(typeof change === 'function' ? change(current) : change) } } };
  });
}

function patchEntry(id: string, entryId: string, change: Partial<StagedBase>) {
  patch(id, ({ staged }) => ({ staged: staged.map((entry) => (entry.id === entryId ? { ...entry, ...change } : entry)) }));
}

function save(id: string) {
  const conversation = getState().conversations[id];
  if (!conversation) return;
  void saveConversation(conversation).then(
    (history) => setState({ history }),
    (error) => console.warn('Assistant history was not saved', error)
  );
}

/** True when the user is looking at this conversation right now. */
const watched = (id: string) => getState().viewing === id && appIsOpen();

/** Something finished. Mark it for the dock, and notify if the app is closed. */
function settled(id: string, body: string, ok: boolean) {
  if (watched(id)) {
    (ok ? haptics.success : haptics.error)();
    return;
  }
  patch(id, { unseen: true, updatedAt: Date.now() });
  const conversation = getState().conversations[id];
  if (!conversation) return;
  if (appIsOpen()) (ok ? haptics.success : haptics.error)();
  else void notifyNow({ title: conversation.title, body, href: conversation.href });
}

const changes = (count: number) => `${count} change${count === 1 ? '' : 's'}`;

function place({ key, scope, title, subtitle, href }: ChatPlace): ChatPlace {
  return { key, scope, title, subtitle, href };
}

/** Ask the assistant. Keeps running whatever screen is open. */
export async function ask<S extends StagedBase>(adapter: AssistantAdapter<S>, id: string, input: AskInput) {
  const { request, attached } = input;
  const before = getState().conversations[id];
  if (before && before.phase !== 'idle') return;
  const now = Date.now();
  const image = 'text' in request ? request.image : undefined;
  const sent = 'text' in request ? { text: request.text, voice: false, image, attached } : { text: 'Voice message', voice: true, attached };
  // A plan still waiting is edited by the reply. One that was applied stays with its turn.
  const pending = before && !before.applied ? (before.staged as S[]) : [];
  const conversation: Conversation = {
    ...(before ?? fromSaved({ ...place(adapter), id, createdAt: now, updatedAt: now, turns: [] })),
    ...place(adapter),
    updatedAt: now,
    phase: 'thinking',
    sent,
    live: [],
    error: null,
    returned: null,
    unseen: false,
  };
  if (before?.applied) Object.assign(conversation, { turns: settledTurns(before), staged: [], looks: {}, applied: false });
  setState((state) => ({
    conversations: { ...state.conversations, [id]: conversation },
    active: { ...state.active, [adapter.key]: id },
  }));
  save(id);

  const controller = new AbortController();
  aborts.set(id, controller);
  const { signal } = controller;
  try {
    const described = attached.map((item) => adapter.describeAttachment(item.id)).filter((line): line is string => !!line);
    const answer = await runInBackground({ title: adapter.title, text: adapter.thinking, href: adapter.href, retry: true, signal }, (say) => {
      patch(id, { live: [] });
      return adapter.ask({
        request: 'text' in request ? { text: request.text || 'Use the attached image.', image } : request,
        attached: described,
        history: conversation.turns.slice(-4).map((turn) => ({ request: turn.request, reply: turn.reply })),
        current: pending,
        instructions: input.instructions,
        signal,
        onLookup: (record) => {
          if (signal.aborted) return;
          patch(id, ({ live }) => ({ live: [...live, record] }));
          say(`${describeLookup(record.call)}…`);
        },
      });
    });
    signal.throwIfAborted();
    if (!answer.transcript && !image) throw new ApiError(400, "The AI didn't catch a request in that. Try again, starting with what you want done.");

    const { actions } = answer;
    const looks = Object.fromEntries(actions.map((entry) => [entry.id, adapter.describe(entry)]));
    patch(id, ({ turns, planImage }) => ({
      updatedAt: Date.now(),
      turns: [
        // A plan the reply replaces was only a draft; the new one is the whole plan.
        ...turns,
        {
          id: `turn-${randomUuid()}`,
          at: now,
          request: 'text' in request ? request.text : answer.transcript,
          voice: 'audioUri' in request,
          image,
          attached,
          reply: answer.reply || (actions.length ? 'Here is the plan.' : 'Nothing to change for that.'),
          dropped: answer.dropped,
          lookups: answer.lookups,
        },
      ],
      staged: actions,
      looks,
      applied: false,
      planImage: image ?? planImage,
      phase: 'idle',
      sent: null,
      live: [],
    }));
    // Only "open these": nothing to approve. Go there, if the user is still here.
    if (actions.length && actions.every((entry) => adapter.opensOnly(entry))) {
      const opened = await Promise.all(actions.map(async (entry) => ({ ...entry, ...(await adapter.apply(entry, {})), status: 'done' as const })));
      patch(id, { staged: opened, applied: true });
      if (watched(id)) adapter.open(opened);
    }
    settled(id, actions.length ? `${changes(actions.length)} to review` : answer.reply || 'Your answer is ready.', true);
  } catch (cause) {
    // Give the words, photo or recording back, so trying again is one tap.
    patch(id, { phase: 'idle', sent: null, live: [], returned: input });
    if (!signal.aborted) {
      adapter.onError?.(cause);
      const network = isNetworkError(cause) && !(cause instanceof ApiError && cause.status === 0);
      patch(id, { error: network ? SLOW_DICTATION_MESSAGE.replace('Dictation', 'The assistant') : cause instanceof Error ? cause.message : 'Could not reach the AI.' });
      settled(id, "Couldn't finish. Open Patchwork to try again.", false);
    }
  } finally {
    aborts.delete(id);
    const current = getState().conversations[id];
    // A first message that never got an answer leaves nothing for the history.
    // It stays in memory, so the chat can hand the words back.
    if (current && !current.turns.length) {
      void deleteConversations((entry) => entry.id === id).then((history) => setState({ history }), () => {});
    } else save(id);
  }
}

/** Stop a request the AI is still working on. Nothing has been changed at that point. */
export function stop(id: string) {
  aborts.get(id)?.abort();
}

/** Apply the ticked changes, one at a time. Keeps going if the user leaves. */
export async function applyPlan<S extends StagedBase>(adapter: AssistantAdapter<S>, id: string) {
  const conversation = getState().conversations[id];
  if (!conversation || conversation.phase !== 'idle') return;
  const queue = (conversation.staged as S[]).filter((entry) => entry.enabled && entry.status !== 'done');
  if (!queue.length) return;
  patch(id, { phase: 'applying', updatedAt: Date.now() });
  let failed = 0;
  await runInBackground({ title: adapter.title, text: `Applying ${changes(queue.length)} in ${adapter.target}…`, href: adapter.href }, async () => {
    for (const entry of queue) {
      patchEntry(id, entry.id, { status: 'running' });
      try {
        patchEntry(id, entry.id, { ...(await adapter.apply(entry, { image: conversation.planImage ?? undefined })), status: 'done' });
      } catch (cause) {
        failed += 1;
        adapter.onError?.(cause);
        patchEntry(id, entry.id, { status: 'failed', result: cause instanceof Error ? cause.message : `${adapter.target} did not accept that.` });
      }
      save(id);
    }
  });
  patch(id, { phase: 'idle', applied: true });
  adapter.afterApply();
  save(id);
  settled(id, failed ? `${queue.length - failed} applied, ${failed} failed` : `${changes(queue.length)} applied`, !failed);
}

export function toggleEntry(id: string, entryId: string) {
  patch(id, ({ staged }) => ({ staged: staged.map((entry) => (entry.id === entryId ? { ...entry, enabled: !entry.enabled } : entry)) }));
}

/** Drop the waiting plan. The history keeps it, marked as not applied. */
export function discardPlan(id: string) {
  snapshotOf(id).current = null;
  patch(id, (current) => ({ turns: settledTurns(current), staged: [], looks: {} }));
  save(id);
}

export function clearError(id: string) {
  patch(id, { error: null });
}

/** The composer took the failed request back. */
export function clearReturned(id: string) {
  patch(id, { returned: null });
}

/** Set by the chat screen while it has focus. */
export function setViewing(id: string | null) {
  setState({ viewing: id });
  if (id && getState().conversations[id]?.unseen) patch(id, { unseen: false });
}

export function dismiss(id: string) {
  patch(id, { unseen: false });
}

/** Start a new conversation. One that is still running carries on by itself. */
export function newChat(key: string) {
  setState(({ active }) => {
    const { [key]: _old, ...rest } = active;
    return { active: rest };
  });
}

/** Work in progress, news, or a plan nobody has decided on: worth coming back to. */
export function unsettled(conversation: Conversation) {
  return conversation.phase !== 'idle' || conversation.unseen || !!conversation.error || !!conversation.returned || (!conversation.applied && conversation.staged.length > 0);
}

/** The chat screen closed. Next time starts fresh unless something is unsettled. */
export function leaveChat(key: string) {
  const { active, conversations } = getState();
  const conversation = conversations[active[key]];
  if (conversation && !unsettled(conversation)) newChat(key);
}

/** Make a conversation from the history the one its chat screen shows. */
export async function openChat(entry: Pick<ConversationSummary, 'id' | 'key'>): Promise<boolean> {
  if (!getState().conversations[entry.id]) {
    const saved = await readConversation(entry.id).catch(() => null);
    if (!saved) return false;
    setState((state) => ({ conversations: { [entry.id]: saved, ...state.conversations } }));
  }
  setState((state) => ({ active: { ...state.active, [entry.key]: entry.id } }));
  return true;
}

export async function loadHistory() {
  if (getState().history) return;
  const history = await loadIndex();
  setState((state) => ({ history: state.history ?? history }));
}

/** Delete conversations for good, stopping any that are running. */
export async function forget(match: (entry: ChatPlace & { id: string }) => boolean) {
  const gone = Object.values(getState().conversations).filter(match);
  for (const { id } of gone) {
    stop(id);
    snapshots.delete(id);
  }
  const ids = new Set(gone.map(({ id }) => id));
  setState(({ conversations, active }) => ({
    conversations: Object.fromEntries(Object.entries(conversations).filter(([id]) => !ids.has(id))),
    active: Object.fromEntries(Object.entries(active).filter(([, id]) => !ids.has(id))),
  }));
  setState({ history: await deleteConversations(match) });
}

/** Conversations to show outside the chat: running, or finished and not looked at yet. */
export function useDockedChats(): Conversation[] {
  const conversations = useAssistantStore((state) => state.conversations);
  const viewing = useAssistantStore((state) => state.viewing);
  return useMemo(
    () =>
      Object.values(conversations)
        .filter((entry) => entry.id !== viewing && (entry.phase !== 'idle' || entry.unseen))
        .sort((a, b) => Number(b.phase !== 'idle') - Number(a.phase !== 'idle') || b.updatedAt - a.updatedAt),
    [conversations, viewing]
  );
}
