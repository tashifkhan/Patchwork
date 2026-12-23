import type { GitHubIssue } from '@/api/types';
import type { Task, TaskList } from '@/features/tasks/model';
import { atDay } from '@/features/tasks/when';
import { formatRelativeDue, parseDate } from '@/lib/format';
import { formatRrule, shorthandToRrule } from '@/lib/recurrence';

/**
 * The to-do assistant's plan: what the AI proposes to do with the user's
 * to-dos, lists and GitHub issues, in a shape the review card can show, the
 * user can switch off row by row, and the runner can apply. Pure code, so it
 * is unit-tested.
 *
 * To-dos go to the model as short refs ("T12") instead of CalDAV ids, so the
 * model never copies a long uid and can't point at one that isn't here.
 * GitHub issues use "owner/repo#12".
 */

export type TaskAction =
  | {
      type: 'create_task';
      title: string;
      notes?: string;
      /** List id, checked against the lists the user has. */
      list?: string;
      /** ISO datetime. */
      due?: string;
      /** Time block start, ISO; `due` is where it ends. */
      start?: string;
      reminder?: string;
      priority?: number | null;
      tags?: string[];
      subtasks?: string[];
      /** Ref of the to-do it goes under. */
      parent?: string;
      /** RRULE without the prefix. */
      repeat?: string;
    }
  | {
      type: 'update_task';
      ref: string;
      title?: string;
      notes?: string;
      /** ISO datetime, or null to clear. */
      due?: string | null;
      start?: string | null;
      reminder?: string | null;
      priority?: number | null;
      addTags?: string[];
      removeTags?: string[];
      pinned?: boolean;
      repeat?: string | null;
    }
  | { type: 'set_done'; refs: string[]; done: boolean }
  | { type: 'move_list'; refs: string[]; list: string }
  | { type: 'delete_task'; refs: string[] }
  | { type: 'open'; refs: string[] }
  | { type: 'create_list'; name: string }
  | { type: 'rename_list'; list: string; name: string }
  | { type: 'github_state'; refs: string[]; state: 'open' | 'closed' };

export type TaskActionType = TaskAction['type'];

/**
 * Everything the assistant can point at, indexed on the phone. Only the map
 * and look-up results reach the model; this stays here so refs resolve and
 * the runner has each to-do's etag.
 */
export interface TaskAssistantContext {
  lists: { id: string; name: string; account?: string }[];
  /** Every to-do, open first, then done by most recent. */
  tasks: Task[];
  byRef: Map<string, Task>;
  refOf: Map<Task, string>;
  /** Tags by how often they're used. */
  tags: string[];
  github: GitHubIssue[];
  githubByRef: Map<string, GitHubIssue>;
}

const identity = (task: Pick<Task, 'account_id' | 'uid'>) => `${task.account_id ?? ''}\u0000${task.uid}`;

export function githubRef(issue: Pick<GitHubIssue, 'repo' | 'number'>) {
  return `${issue.repo}#${issue.number}`;
}

export function taskAssistantContext(tasks: Task[], lists: TaskList[], github: GitHubIssue[] = []): TaskAssistantContext {
  const flat: Task[] = [];
  const walk = (items: Task[]) => {
    for (const item of items) {
      flat.push(item);
      if (item.children?.length) walk(item.children);
    }
  };
  walk(tasks);
  const ordered = [
    ...flat.filter((task) => !task.completed),
    ...flat.filter((task) => task.completed).sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? '')),
  ];
  const byRef = new Map<string, Task>();
  const refOf = new Map<Task, string>();
  ordered.forEach((task, index) => {
    const ref = `T${index + 1}`;
    byRef.set(ref, task);
    refOf.set(task, ref);
  });
  const tagCount = new Map<string, number>();
  for (const task of ordered) for (const tag of task.tags) tagCount.set(tag, (tagCount.get(tag) ?? 0) + 1);
  return {
    lists: lists.filter((list) => !list.is_deck).map((list) => ({ id: list.id, name: list.name, account: list.account_id })),
    tasks: ordered,
    byRef,
    refOf,
    tags: [...tagCount].sort((a, b) => b[1] - a[1]).map(([tag]) => tag),
    github,
    githubByRef: new Map(github.map((issue) => [githubRef(issue), issue])),
  };
}

/** The parent's ref, for showing checklists. */
export function parentRef(task: Task, context: TaskAssistantContext): string | undefined {
  if (!task.parent_uid) return undefined;
  const parent = context.tasks.find((candidate) => identity(candidate) === `${task.account_id ?? ''}\u0000${task.parent_uid}`);
  return parent ? context.refOf.get(parent) : undefined;
}

export function priorityName(priority: number | null | undefined): 'high' | 'medium' | 'low' | undefined {
  if (priority == null || priority === 0) return undefined;
  if (priority <= 4) return 'high';
  if (priority === 5) return 'medium';
  return 'low';
}

const REF = /^T\d+$/;

/** A ref as the plan stores it ("t3", " T3 " become "T3"), or null when it isn't one of ours. */
export function normalizeRef(value: unknown, context: Pick<TaskAssistantContext, 'byRef'>): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const raw = String(value).trim().toUpperCase();
  const ref = /^\d+$/.test(raw) ? `T${raw}` : raw;
  return REF.test(ref) && context.byRef.has(ref) ? ref : null;
}

function refList(value: unknown, context: Pick<TaskAssistantContext, 'byRef'>): string[] {
  const raw = Array.isArray(value) ? value : value == null ? [] : [value];
  return [...new Set(raw.map((item) => normalizeRef(item, context)).filter((ref): ref is string => ref != null))];
}

function githubRefList(value: unknown, context: Pick<TaskAssistantContext, 'githubByRef'>): string[] {
  const raw = Array.isArray(value) ? value : value == null ? [] : [value];
  const found = raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .map((item) => [...context.githubByRef.keys()].find((ref) => ref.toLowerCase() === item.toLowerCase()))
    .filter((ref): ref is string => !!ref);
  return [...new Set(found)];
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function strings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value.map(text).filter((item): item is string => item != null);
  return list.length ? list : undefined;
}

const CLEAR = ['none', 'null', 'clear', 'no date', 'remove'];

/**
 * A date the model gave, as the app stores it. A bare day lands at 23:59
 * local, like the date shortcuts; a day and time is local time. Returns null
 * for "clear" and undefined for nothing usable.
 */
export function readWhen(value: unknown): string | null | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  if (CLEAR.includes(raw.toLowerCase())) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const date = parseDate(raw);
    return date ? atDay(date) : undefined;
  }
  const local = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(raw);
  if (local && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)) {
    const [, y, m, d, hh, mm] = local.map(Number);
    const date = new Date(y, m - 1, d, hh, mm, 0, 0);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** "high", "medium", "low" or "none" as a CalDAV PRIORITY. */
export function readPriority(value: unknown): number | null | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 9) return value === 0 ? null : value;
  const raw = text(value)?.toLowerCase();
  if (!raw) return undefined;
  if (['high', 'highest', 'urgent', 'important', '!!!'].includes(raw)) return 1;
  if (['medium', 'normal', '!!'].includes(raw)) return 5;
  if (['low', 'lowest', 'someday', '!'].includes(raw)) return 9;
  if (['none', 'no', 'clear'].includes(raw)) return null;
  return undefined;
}

/** "daily", "weekly", "monthly", "yearly", "weekdays", "every 2 weeks", the app's shorthand, or "none". */
export function readRepeat(value: unknown): string | null | undefined {
  const raw = text(value)?.toLowerCase();
  if (!raw) return undefined;
  if (CLEAR.includes(raw) || raw === 'never') return null;
  const simple: Record<string, string> = {
    daily: formatRrule({ freq: 'DAILY', interval: 1 }),
    weekly: formatRrule({ freq: 'WEEKLY', interval: 1 }),
    monthly: formatRrule({ freq: 'MONTHLY', interval: 1 }),
    yearly: formatRrule({ freq: 'YEARLY', interval: 1 }),
    weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  };
  if (simple[raw]) return simple[raw];
  const every = /^every (\d+) (day|week|month|year)s?$/.exec(raw);
  if (every) return shorthandToRrule(`${every[1]}${every[2][0]}`) ?? undefined;
  if (/^FREQ=/i.test(raw)) return raw.toUpperCase();
  return shorthandToRrule(raw) ?? undefined;
}

function bool(value: unknown): boolean | undefined {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return undefined;
}

/** Match a list id or name the model gave to one the user has. */
export function matchList(value: unknown, lists: TaskAssistantContext['lists']): string | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const byId = lists.find((list) => list.id === raw);
  if (byId) return byId.id;
  const lower = raw.toLowerCase();
  return (
    lists.find((list) => list.name.toLowerCase() === lower) ??
    lists.find((list) => list.name.toLowerCase().replace(/\s+/g, '') === lower.replace(/\s+/g, ''))
  )?.id;
}

export interface ParsedPlan {
  actions: TaskAction[];
  /** Actions the model proposed that made no sense here, and why. */
  dropped: string[];
}

/** Read the model's actions into a checked plan. Anything that can't run is dropped with a reason. */
export function parseTaskActions(raw: unknown[], context: TaskAssistantContext): ParsedPlan {
  const actions: TaskAction[] = [];
  const dropped: string[] = [];
  for (const item of raw) {
    const result = parseAction(item, context);
    if (typeof result === 'string') dropped.push(result);
    else if (result) actions.push(result);
  }
  return { actions, dropped };
}

function parseAction(value: unknown, context: TaskAssistantContext): TaskAction | string | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  switch (item.type) {
    case 'create_task': {
      const title = text(item.title);
      if (!title) return 'A new to-do had no title.';
      const wantedList = text(item.list);
      const list = matchList(wantedList, context.lists);
      if (wantedList && !list) return `There is no "${wantedList}" list.`;
      return {
        type: 'create_task',
        title,
        notes: text(item.notes),
        list,
        due: readWhen(item.due) ?? undefined,
        start: readWhen(item.start) ?? undefined,
        reminder: readWhen(item.reminder) ?? undefined,
        priority: readPriority(item.priority) ?? undefined,
        tags: strings(item.tags),
        subtasks: strings(item.subtasks),
        parent: normalizeRef(item.parent, context) ?? undefined,
        repeat: readRepeat(item.repeat) ?? undefined,
      };
    }
    case 'update_task': {
      const ref = normalizeRef(item.ref, context);
      if (!ref) return null;
      const action: TaskAction = {
        type: 'update_task',
        ref,
        title: text(item.title),
        notes: text(item.notes),
        due: readWhen(item.due),
        start: readWhen(item.start),
        reminder: readWhen(item.reminder),
        priority: readPriority(item.priority),
        addTags: strings(item.addTags),
        removeTags: strings(item.removeTags),
        pinned: bool(item.pinned),
        repeat: readRepeat(item.repeat),
      };
      const changes = Object.entries(action).filter(([name, change]) => name !== 'type' && name !== 'ref' && change !== undefined);
      return changes.length ? action : null;
    }
    case 'set_done': {
      const refs = refList(item.refs ?? item.ref, context);
      return refs.length ? { type: 'set_done', refs, done: item.done !== false && item.done !== 'false' } : null;
    }
    case 'move_list': {
      const refs = refList(item.refs ?? item.ref, context);
      const list = matchList(item.list, context.lists);
      if (!refs.length) return null;
      if (!list) return `There is no "${text(item.list) ?? ''}" list to move to.`;
      const moving = refs.filter((ref) => context.byRef.get(ref)?.list_id !== list);
      return moving.length ? { type: 'move_list', refs: moving, list } : null;
    }
    case 'delete_task': {
      const refs = refList(item.refs ?? item.ref, context);
      return refs.length ? { type: 'delete_task', refs } : null;
    }
    case 'open': {
      const refs = refList(item.refs ?? item.ref, context);
      return refs.length ? { type: 'open', refs } : null;
    }
    case 'create_list': {
      const name = text(item.name);
      if (!name) return 'A new list had no name.';
      if (context.lists.some((list) => list.name.toLowerCase() === name.toLowerCase())) return `There is already a "${name}" list.`;
      return { type: 'create_list', name };
    }
    case 'rename_list': {
      const list = matchList(item.list, context.lists);
      const name = text(item.name);
      if (!list || !name) return 'A list rename was missing the list or the new name.';
      return { type: 'rename_list', list, name };
    }
    case 'github_state': {
      const refs = githubRefList(item.refs ?? item.ref, context);
      const state = item.state === 'open' || item.state === 'reopen' ? 'open' : item.state === 'closed' || item.state === 'close' ? 'closed' : null;
      if (!refs.length) return context.github.length ? null : 'GitHub isn\'t connected.';
      if (!state) return 'A GitHub change had no state.';
      return { type: 'github_state', refs, state };
    }
    default:
      return typeof item.type === 'string' ? `Patchwork can't do "${item.type}" yet.` : null;
  }
}

/** Every ref an action touches, for opening afterwards. */
export function actionRefs(action: TaskAction): string[] {
  switch (action.type) {
    case 'create_task':
      return action.parent ? [action.parent] : [];
    case 'update_task':
      return [action.ref];
    case 'set_done':
    case 'move_list':
    case 'open':
      return action.refs;
    default:
      return [];
  }
}

export type ActionIcon =
  | 'plus-circle-outline'
  | 'pencil-outline'
  | 'check-circle-outline'
  | 'restore'
  | 'folder-move-outline'
  | 'delete-outline'
  | 'open-in-app'
  | 'playlist-plus'
  | 'playlist-edit'
  | 'github';

function whenLabel(iso: string) {
  return formatRelativeDue(iso).label || iso;
}

/** How an action reads on its review row. */
export function describeTaskAction(
  action: TaskAction,
  context: Pick<TaskAssistantContext, 'byRef' | 'lists' | 'githubByRef'>
): { icon: ActionIcon; title: string; detail?: string; danger?: boolean } {
  const name = (ref: string) => context.byRef.get(ref)?.title ?? ref;
  const list = (refs: string[]) =>
    refs.length === 1 ? name(refs[0]) : refs.length <= 3 ? refs.map(name).join(', ') : `${refs.slice(0, 2).map(name).join(', ')} and ${refs.length - 2} more`;
  const listName = (id: string | undefined) => context.lists.find((candidate) => candidate.id === id)?.name;
  const count = (refs: string[]) => (refs.length === 1 ? '' : ` ${refs.length} to-dos`);
  switch (action.type) {
    case 'create_task':
      return {
        icon: 'plus-circle-outline',
        title: `Add "${action.title}"`,
        detail:
          [
            action.parent ? `under ${name(action.parent)}` : listName(action.list) ? `in ${listName(action.list)}` : undefined,
            action.start && action.due ? `${whenLabel(action.start)} to ${whenLabel(action.due)}` : action.due ? whenLabel(action.due) : undefined,
            action.repeat ? 'repeats' : undefined,
            action.reminder ? `reminder ${whenLabel(action.reminder)}` : undefined,
            priorityName(action.priority) ? `${priorityName(action.priority)} priority` : undefined,
            action.tags?.length ? action.tags.map((tag) => `#${tag}`).join(' ') : undefined,
            action.subtasks?.length ? `${action.subtasks.length} checklist item${action.subtasks.length === 1 ? '' : 's'}` : undefined,
          ]
            .filter(Boolean)
            .join(' · ') || undefined,
      };
    case 'update_task': {
      const changes = [
        action.title ? `rename to "${action.title}"` : undefined,
        action.notes ? 'new notes' : undefined,
        action.due === null ? 'clear the date' : action.due ? `due ${whenLabel(action.due)}` : undefined,
        action.start === null ? 'clear the time block' : action.start ? `starts ${whenLabel(action.start)}` : undefined,
        action.reminder === null ? 'clear the reminder' : action.reminder ? `reminder ${whenLabel(action.reminder)}` : undefined,
        action.priority === null ? 'clear priority' : priorityName(action.priority) ? `${priorityName(action.priority)} priority` : undefined,
        action.addTags?.length ? `add ${action.addTags.map((tag) => `#${tag}`).join(' ')}` : undefined,
        action.removeTags?.length ? `remove ${action.removeTags.map((tag) => `#${tag}`).join(' ')}` : undefined,
        action.pinned === true ? 'pin' : action.pinned === false ? 'unpin' : undefined,
        action.repeat === null ? 'stop repeating' : action.repeat ? 'repeat' : undefined,
      ].filter(Boolean);
      return { icon: 'pencil-outline', title: `Edit "${name(action.ref)}"`, detail: changes.join(', ') };
    }
    case 'set_done':
      return action.done
        ? { icon: 'check-circle-outline', title: `Tick off${count(action.refs)}`, detail: list(action.refs) }
        : { icon: 'restore', title: `Reopen${count(action.refs)}`, detail: list(action.refs) };
    case 'move_list':
      return { icon: 'folder-move-outline', title: `Move to ${listName(action.list) ?? 'another list'}`, detail: list(action.refs) };
    case 'delete_task':
      return {
        icon: 'delete-outline',
        title: action.refs.length === 1 ? `Delete "${name(action.refs[0])}"` : `Delete ${action.refs.length} to-dos`,
        detail: action.refs.length === 1 ? 'It goes to the recycle bin.' : `${list(action.refs)}. They go to the recycle bin.`,
        danger: true,
      };
    case 'open':
      return { icon: 'open-in-app', title: action.refs.length === 1 ? 'Open it' : `Open ${action.refs.length} to-dos`, detail: list(action.refs) };
    case 'create_list':
      return { icon: 'playlist-plus', title: `New list "${action.name}"` };
    case 'rename_list':
      return { icon: 'playlist-edit', title: `Rename ${listName(action.list) ?? 'a list'}`, detail: `to "${action.name}"` };
    case 'github_state': {
      const titles = action.refs.map((ref) => context.githubByRef.get(ref)?.title ?? ref);
      return {
        icon: 'github',
        title: `${action.state === 'closed' ? 'Close' : 'Reopen'} ${action.refs.length === 1 ? action.refs[0] : `${action.refs.length} GitHub issues`}`,
        detail: titles.slice(0, 3).join(', '),
      };
    }
  }
}
