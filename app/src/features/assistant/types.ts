import type MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps, ReactNode } from 'react';

import type { AssistantScope } from '@/stores/settings-store';

import type { AssistantTurn, LookupRecord } from './engine';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Something the user can hand the assistant in full: a to-do, a list, a card, an issue, a day. */
export interface AttachOption {
  id: string;
  title: string;
  subtitle?: string;
  icon: IconName;
  /** Section it's listed under, e.g. "To-dos" or "Lists". */
  group: string;
}

export type Picked = { uri: string; mimeType: string; name: string; width: number; height: number };

/** What every assistant's staged action carries; each adds its own `action` and details. */
export interface StagedBase {
  id: string;
  enabled: boolean;
  problem?: string;
  /** A softer note: what the runner chose in its place. */
  note?: string;
  status: 'idle' | 'running' | 'done' | 'failed';
  result?: string;
}

export interface ActionLook {
  icon: string;
  title: string;
  detail?: string;
  danger?: boolean;
}

export type AssistantRequest = { text: string; image?: { uri: string; mimeType: string } } | { audioUri: string; mimeType: string };

/** Which chat this is: one per assistant, and one per board for the board assistants. */
export interface ChatPlace {
  /** `todos`, or `board:<ref>`. Conversations with the same key share a screen. */
  key: string;
  scope: AssistantScope;
  title: string;
  /** The board's name, or what the to-do assistant covers. */
  subtitle: string;
  /** The chat's route. */
  href: string;
}

/**
 * The data a waiting plan was made against. A plan's refs are positions in
 * this copy, so a sync can't point it at different to-dos. It belongs to the
 * conversation, not the screen, so it survives leaving and coming back.
 */
export interface Snapshot<T> {
  current: T | null;
}

/**
 * One assistant, plugged into the shared chat: its words, how it asks, how
 * it applies a change and what it opens afterwards. The to-do, Jira and Deck
 * assistants each provide one.
 */
export interface AssistantAdapter<S extends StagedBase> extends ChatPlace {
  chip: { icon: IconName; label: string };
  greeting: string;
  heading: string;
  intro: string;
  suggestions: { label: string; prompt: string; icon: IconName }[];
  placeholder: string;
  /** "Talk to the board", for the mic button. */
  talkLabel: string;
  /** Shown while the AI works: "Reading your to-dos…". */
  thinking: string;
  /** Where changes go, for "Applying in Jira…" and errors. */
  target: string;
  ask(input: {
    request: AssistantRequest;
    attached: string[];
    history: AssistantTurn[];
    current: S[];
    instructions: string;
    onLookup: (record: LookupRecord) => void;
    signal: AbortSignal;
  }): Promise<{ transcript: string; reply: string; actions: S[]; dropped: string[]; lookups: LookupRecord[] }>;
  apply(entry: S, extras: { image?: Picked }): Promise<Partial<S> & { result: string }>;
  /** Refresh caches once a plan is applied. */
  afterApply(): void;
  describe(entry: S): ActionLook;
  /** An extra line under a row, e.g. "Assignee: Priya". */
  detailLine?(entry: S): string | undefined;
  /** How many things the enabled plan deletes, and what to say before it does. */
  deletes(entries: S[]): { count: number; title: string; message: string } | null;
  /** The entry only opens things: nothing to approve. */
  opensOnly(entry: S): boolean;
  /** Something to open once applied, or null. */
  canOpen(entry: S): boolean;
  open(entries: S[]): void;
  /** The card's review button label, given what can be opened. */
  reviewLabel(entries: S[]): string;
  attachOptions(): AttachOption[];
  describeAttachment(id: string): string | null;
  /** A details sheet for one row (Jira). Without it, tapping a row toggles it. */
  details?(props: { entry: S; index: number; total: number; locked: boolean; onToggle: () => void; onClose: () => void }): ReactNode;
  onError?(cause: unknown): void;
}

/** One change as it is remembered: how the row looked and what became of it. */
export interface ChangeRecord extends ActionLook {
  /** `waiting`: never applied. `skipped`: unticked when the rest was applied. */
  status: 'waiting' | 'skipped' | 'done' | 'failed';
  result?: string;
}

/** One exchange in a chat. */
export interface ChatTurn {
  id: string;
  at: number;
  request: string;
  voice: boolean;
  /** The photo itself is only kept until the app closes. */
  image?: Picked;
  hadImage?: boolean;
  attached: AttachOption[];
  reply: string;
  dropped: string[];
  lookups: LookupRecord[];
  /** The plan that came with this reply, once it is settled or read back. */
  changes?: ChangeRecord[];
  /** The run ended without an answer: stopped, or the app closed. */
  unfinished?: boolean;
}

export interface AskInput {
  /** Words, or a voice note. */
  request: { text: string; image?: Picked } | { audioUri: string; mimeType: string };
  attached: AttachOption[];
  instructions: string;
}

export interface SentRequest {
  text: string;
  voice: boolean;
  image?: Picked;
  attached: AttachOption[];
}

export interface Conversation extends ChatPlace {
  id: string;
  createdAt: number;
  updatedAt: number;
  turns: ChatTurn[];
  /** The plan under the last turn. */
  staged: StagedBase[];
  /** Each staged row as it looked when the plan arrived. */
  looks: Record<string, ActionLook>;
  applied: boolean;
  phase: 'idle' | 'thinking' | 'applying';
  /** The request being worked on, and what it has looked up so far. */
  sent: SentRequest | null;
  live: LookupRecord[];
  planImage: Picked | null;
  error: string | null;
  /** A failed request, handed back so a retry is one tap. */
  returned: AskInput | null;
  /** Something finished while the user was elsewhere. */
  unseen: boolean;
}
