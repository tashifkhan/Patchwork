import type { GitHubIssuesResult } from '@/features/github/types';
import type { BinEntry } from '@/lib/recycle-bin';
import type { DeviceEvent } from '@/lib/device-events';
import type { Task } from '@/features/tasks/model';
import { describeRrule } from '@/lib/recurrence';

import { arg, rows, score, words, type AssistantDomain, type LookupTool } from '@/features/assistant/engine';
import { RANGE_HINT, clock, inRange, rangeDays, readRange, stamp } from '@/features/assistant/ranges';

import { githubRef, parentRef, priorityName, type TaskAssistantContext } from './plan';

/** What the to-do assistant's tools read from. */
export interface TodoEnv {
  context: TaskAssistantContext;
  /** Reads the phone's calendars, or null when calendar access is off. */
  events: ((from: Date, to: Date) => Promise<DeviceEvent[]>) | null;
  mondayFirst: boolean;
  now?: Date;
  deleted?: () => Promise<BinEntry[]>;
  githubHistory?: (state: 'closed' | 'all') => Promise<GitHubIssuesResult>;
}

const ROWS = 25;

function listName(task: Task, env: TodoEnv) {
  return env.context.lists.find((list) => list.id === task.list_id)?.name ?? task.list_name;
}

/** One to-do as one line: ref, title, list, when, priority, tags, flags. */
export function taskRow(task: Task, env: TodoEnv): (string | undefined | false)[] {
  const ref = env.context.refOf.get(task) ?? '?';
  const parent = parentRef(task, env.context);
  return [
    ref,
    task.title,
    listName(task, env),
    task.start_at && task.due_at ? `${stamp(task.start_at)} to ${clock(task.due_at)}` : task.due_at ? `due ${stamp(task.due_at)}` : undefined,
    priorityName(task.priority),
    task.tags.length ? task.tags.map((tag) => `#${tag}`).join(' ') : undefined,
    task.rrule ? 'repeats' : undefined,
    task.pinned && 'pinned',
    parent && `under ${parent}`,
    task.children.length ? `${task.children.filter((child) => child.completed).length}/${task.children.length} checklist` : undefined,
    task.completed && (task.completed_at ? `done ${stamp(task.completed_at)}` : 'done'),
  ];
}

function pick(env: TodoEnv, filter: (task: Task) => boolean, args: Record<string, unknown>, fallback = ROWS) {
  const found = env.context.tasks.filter(filter);
  return rows(found.map((task) => taskRow(task, env)), found.length, arg.number(args, 'limit', fallback, 60));
}

function listFilter(args: Record<string, unknown>, env: TodoEnv): ((task: Pick<Task, 'list_id'>) => boolean) | string {
  const wanted = arg.text(args, 'list');
  if (!wanted) return () => true;
  const lower = wanted.toLowerCase();
  const list = env.context.lists.find((candidate) => candidate.id === wanted || candidate.name.toLowerCase() === lower);
  if (!list) return `No list called "${wanted}". Lists: ${env.context.lists.map((candidate) => candidate.name).join(', ')}`;
  return (task) => task.list_id === list.id;
}

function due(task: Task) {
  return task.due_at ? new Date(task.due_at.length === 10 ? `${task.due_at}T23:59:00` : task.due_at) : null;
}

async function taskHistory(args: Record<string, unknown>, env: TodoEnv, includeDeleted = true) {
  const inList = listFilter(args, env);
  if (typeof inList === 'string') return inList;
  const rangeText = arg.text(args, 'range');
  const range = readRange(rangeText, env.now, env.mondayFirst);
  if (rangeText && !range) return `Unknown range. Use ${RANGE_HINT}.`;
  const query = words(arg.text(args, 'query') ?? '');
  const records = env.context.tasks.filter((task) => task.completed && inList(task)).map((task) => ({
    when: task.completed_at ?? task.updated_at,
    text: `${task.title} ${task.markdown} ${task.tags.join(' ')}`,
    cells: [...taskRow(task, env), !task.completed_at && (task.updated_at ? `completion unknown, edited ${stamp(task.updated_at)}` : 'completion date unknown')],
  }));
  if (includeDeleted && env.deleted) {
    for (const entry of await env.deleted()) {
      const list = env.context.lists.find((item) => item.id === entry.task.list_id);
      if (!list || !inList(entry.task)) continue;
      records.push({
        when: entry.deletedAt, text: entry.task.title,
        cells: [entry.task.title, list.name, `deleted ${stamp(entry.deletedAt)}`],
      });
    }
  }
  const found = records.filter(({ when, text }) => (!range || (when && inRange(new Date(when), range))) && score(text, query))
    .sort((a, b) => (Date.parse(b.when ?? '') || 0) - (Date.parse(a.when ?? '') || 0));
  const offset = arg.number(args, 'offset', 0, found.length);
  const limit = arg.number(args, 'limit', 40, 60);
  return `${found.length} matches, offset ${offset}.\n` + rows(found.slice(offset, offset + limit).map((item) => item.cells), found.length - offset, limit);
}

const tools: LookupTool<TodoEnv>[] = [
  {
    name: 'find_todos',
    args: 'query: string, list?: string, done?: boolean, limit?: number',
    about: 'to-dos whose title, notes or tags match the words, best first. done=true searches finished ones too.',
    run(args, env) {
      const query = words(arg.text(args, 'query') ?? '');
      const inList = listFilter(args, env);
      if (typeof inList === 'string') return inList;
      const done = arg.bool(args, 'done') ?? false;
      const scored = env.context.tasks
        .filter((task) => (done || !task.completed) && inList(task))
        .map((task) => ({ task, score: score(`${task.title} ${task.markdown || task.description} ${task.tags.join(' ')}`, query) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
      return rows(scored.map((entry) => taskRow(entry.task, env)), scored.length, arg.number(args, 'limit', ROWS, 60));
    },
  },
  {
    name: 'todos_due',
    args: `range: ${RANGE_HINT}, list?: string, done?: boolean`,
    about: 'open to-dos due in the range, soonest first.',
    run(args, env) {
      const range = readRange(arg.text(args, 'range'), env.now, env.mondayFirst);
      if (!range) return `Unknown range. Use ${RANGE_HINT}.`;
      const inList = listFilter(args, env);
      if (typeof inList === 'string') return inList;
      const done = arg.bool(args, 'done') ?? false;
      const found = env.context.tasks
        .filter((task) => (done || !task.completed) && inList(task))
        .filter((task) => {
          const date = due(task);
          return !!date && inRange(date, range);
        })
        .sort((a, b) => due(a)!.getTime() - due(b)!.getTime());
      return rows(found.map((task) => taskRow(task, env)), found.length, arg.number(args, 'limit', 40, 80));
    },
  },
  {
    name: 'todos_in_list',
    args: 'list: string, done?: boolean, limit?: number',
    about: 'open to-dos in one list, in list order. done=true adds finished ones.',
    run(args, env) {
      const inList = listFilter(args, env);
      if (typeof inList === 'string') return inList;
      const done = arg.bool(args, 'done') ?? false;
      return pick(env, (task) => (done || !task.completed) && inList(task), args, 40);
    },
  },
  {
    name: 'todos_tagged',
    args: 'tag: string, done?: boolean',
    about: 'to-dos with a tag (no #).',
    run(args, env) {
      const tag = (arg.text(args, 'tag') ?? '').replace(/^#/, '').toLowerCase();
      const done = arg.bool(args, 'done') ?? false;
      return pick(env, (task) => (done || !task.completed) && task.tags.some((candidate) => candidate.toLowerCase() === tag), args, 40);
    },
  },
  {
    name: 'undated_todos',
    args: 'list?: string, limit?: number',
    about: 'open to-dos with no due date, for planning.',
    run(args, env) {
      const inList = listFilter(args, env);
      if (typeof inList === 'string') return inList;
      return pick(env, (task) => !task.completed && !task.due_at && inList(task), args, 40);
    },
  },
  {
    name: 'history',
    args: `list?: string, query?: string, range?: ${RANGE_HINT}, offset?: number, limit?: number`,
    about: 'Completed to-dos and retained recycle bin entries in current lists. All dates by default. For GitHub history use github_issues with state closed.',
    run: taskHistory,
  },
  {
    name: 'recently_done',
    args: `range?: ${RANGE_HINT}`,
    about: 'Completed to-dos, newest first. Last 7 days by default. Missing completion dates use labeled last edits.',
    run(args, env) {
      return taskHistory({ ...args, range: arg.text(args, 'range') ?? 'last 7 days' }, env, false);
    },
  },
  {
    name: 'get_todos',
    args: 'refs: string[]',
    about: 'full details of up to 8 to-dos: notes, checklist, reminder, repeat.',
    run(args, env) {
      const raw = Array.isArray(args.refs) ? args.refs : [args.refs ?? args.ref];
      const refs = raw.map((ref) => String(ref ?? '').trim().toUpperCase()).filter(Boolean).slice(0, 8);
      return refs
        .map((ref) => {
          const task = env.context.byRef.get(ref);
          if (!task) return `${ref}: not found`;
          const notes = (task.markdown || task.description || '').trim();
          const lines = [
            taskRow(task, env).filter(Boolean).join(' | '),
            task.reminder_at ? `reminder ${stamp(task.reminder_at)}` : '',
            task.rrule ? `repeats: ${describeRrule(task.rrule) ?? task.rrule}` : '',
            notes ? `notes: ${notes.length > 600 ? `${notes.slice(0, 600)}…` : notes}` : '',
            ...task.children.map((child) => `  - [${child.completed ? 'x' : ' '}] ${env.context.refOf.get(child) ?? ''} ${child.title}`),
          ];
          return lines.filter(Boolean).join('\n');
        })
        .join('\n\n');
    },
  },
  {
    name: 'calendar_events',
    args: `range: ${RANGE_HINT}`,
    about: "events on the phone's calendars, for planning around meetings. At most 31 days.",
    async run(args, env) {
      if (!env.events) return 'Calendar access is off. The user can turn on phone calendars in Settings > Calendar.';
      const range = readRange(arg.text(args, 'range'), env.now, env.mondayFirst);
      if (!range || !range.from) return `Unknown range. Use ${RANGE_HINT} (not "overdue").`;
      if (rangeDays(range) > 31) return 'That range is too long. Ask for 31 days or fewer.';
      const events = (await env.events(range.from, range.to)).sort((a, b) => a.start.localeCompare(b.start));
      return rows(
        events.map((event) => [
          event.allDay ? `${stamp(event.start)} all day` : `${stamp(event.start)} to ${clock(event.end)}`,
          event.title,
          event.location,
          event.calendarTitle,
        ]),
        events.length,
        60
      );
    },
  },
  {
    name: 'free_time',
    args: 'day: "today", "tomorrow" or "YYYY-MM-DD", from?: "HH:MM", to?: "HH:MM", min_minutes?: number',
    about: 'gaps between calendar events and time-blocked to-dos on one day (default 09:00 to 18:00), for scheduling.',
    async run(args, env) {
      const range = readRange(arg.text(args, 'day') ?? 'today', env.now, env.mondayFirst);
      if (!range?.from || rangeDays(range) !== 1) return 'Give one day.';
      const at = (value: string | undefined, fallback: string) => {
        const [h, m] = (value && /^\d{1,2}:\d{2}$/.test(value) ? value : fallback).split(':').map(Number);
        const date = new Date(range.from!);
        date.setHours(h, m, 0, 0);
        return date;
      };
      const start = at(arg.text(args, 'from'), '09:00');
      const end = at(arg.text(args, 'to'), '18:00');
      const minimum = arg.number(args, 'min_minutes', 30, 480);
      const busy: { from: Date; to: Date }[] = [];
      if (env.events) {
        for (const event of await env.events(range.from, range.to)) {
          if (!event.allDay) busy.push({ from: new Date(event.start), to: new Date(event.end) });
        }
      }
      for (const task of env.context.tasks) {
        if (task.completed || !task.start_at || !task.due_at) continue;
        const from = new Date(task.start_at);
        if (inRange(from, range)) busy.push({ from, to: new Date(task.due_at) });
      }
      busy.sort((a, b) => a.from.getTime() - b.from.getTime());
      const gaps: string[] = [];
      let cursor = start;
      for (const block of busy) {
        if (block.to <= cursor) continue;
        if (block.from > cursor && (block.from.getTime() - cursor.getTime()) / 60000 >= minimum && cursor < end) {
          gaps.push(`${clock(cursor.toISOString())} to ${clock((block.from < end ? block.from : end).toISOString())}`);
        }
        if (block.to > cursor) cursor = block.to;
      }
      if (end > cursor && (end.getTime() - cursor.getTime()) / 60000 >= minimum) gaps.push(`${clock(cursor.toISOString())} to ${clock(end.toISOString())}`);
      const note = env.events ? '' : ' (calendar access is off, so only time-blocked to-dos count as busy)';
      return gaps.length ? `Free on ${range.label}${note}:\n${gaps.join('\n')}` : `No free gaps of ${minimum} minutes on ${range.label}${note}.`;
    },
  },
  {
    name: 'github_issues',
    args: 'query?: string, repo?: string, state?: "open" | "closed" | "all"',
    about: 'GitHub issues. Use closed or all to fetch history from selected repositories beyond the live view. Historical results are read only.',
    async run(args, env) {
      const query = words(arg.text(args, 'query') ?? '');
      const repo = arg.text(args, 'repo')?.toLowerCase();
      const state = arg.text(args, 'state') ?? 'open';
      const history = state === 'closed' || state === 'all' ? await env.githubHistory?.(state) : undefined;
      if (!history && !env.context.github.length) return 'No GitHub issues loaded.';
      const found = (history?.issues ?? env.context.github)
        .filter((issue) => (state === 'all' || issue.state === state) && (!repo || issue.repo.toLowerCase().includes(repo)))
        .map((issue) => ({ issue, score: score(`${issue.title} ${issue.labels.map((label) => label.name).join(' ')}`, query) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
      const note = history?.warnings.length ? 'Partial GitHub history. Some issues could not be loaded.\n' : '';
      return note + rows(
        found.map(({ issue }) => [
          githubRef(issue),
          issue.title,
          issue.state,
          issue.labels.length ? issue.labels.map((label) => label.name).join(', ') : undefined,
          issue.assignees.length ? `@${issue.assignees.map((user) => user.login).join(' @')}` : undefined,
          issue.closed_at ? `closed ${stamp(issue.closed_at)}` : `updated ${stamp(issue.updated_at)}`,
        ]),
        found.length,
        arg.number(args, 'limit', ROWS, 60)
      );
    },
  },
  {
    name: 'get_github_issue',
    args: 'ref: string',
    about: 'one GitHub issue with its body.',
    run(args, env) {
      const ref = arg.text(args, 'ref') ?? '';
      const issue = [...env.context.githubByRef.entries()].find(([key]) => key.toLowerCase() === ref.toLowerCase())?.[1];
      if (!issue) return `${ref}: not found`;
      const body = issue.body.trim();
      return [
        `${githubRef(issue)} | ${issue.title} | ${issue.state}`,
        issue.html_url,
        body ? (body.length > 1200 ? `${body.slice(0, 1200)}…` : body) : '(no description)',
      ].join('\n');
    },
  },
];

/** Names and counts: always sent, a few hundred tokens however many to-dos there are. */
function map(env: TodoEnv): string {
  const { context } = env;
  const open = context.tasks.filter((task) => !task.completed);
  const now = env.now ?? new Date();
  const today = readRange('today', now)!;
  const week = readRange('next 7 days', now)!;
  // A day-only due date sits at 23:59, so it isn't overdue until the day ends.
  const overdue = open.filter((task) => {
    const date = due(task);
    return !!date && date < now;
  });
  const dueToday = open.filter((task) => {
    const date = due(task);
    return !!date && inRange(date, today) && date >= now;
  });
  const soon = open.filter((task) => {
    const date = due(task);
    return !!date && inRange(date, week);
  });
  const lines = [
    `Lists (name | open | done): ${context.lists
      .map((list) => {
        const inList = context.tasks.filter((task) => task.list_id === list.id);
        return `${list.name} | ${inList.filter((task) => !task.completed).length} | ${inList.filter((task) => task.completed).length}`;
      })
      .join('; ')}`,
    context.tags.length ? `Tags: ${context.tags.slice(0, 40).map((tag) => `#${tag}`).join(' ')}${context.tags.length > 40 ? ` (+${context.tags.length - 40})` : ''}` : 'No tags yet.',
    `Open to-dos: ${open.length}. Overdue ${overdue.length}, due later today ${dueToday.length}, due in the next 7 days ${soon.length}, no date ${open.filter((task) => !task.due_at).length}, pinned ${open.filter((task) => task.pinned).length}.`,
  ];
  // Overdue and today are what people ask about most, so they come free.
  const urgent = [...overdue, ...dueToday].slice(0, 12);
  if (urgent.length) {
    lines.push(`Overdue and due today:\n${rows(urgent.map((task) => taskRow(task, env)), overdue.length + dueToday.length, 12)}`);
  }
  lines.push(env.events ? 'Phone calendars: on.' : 'Phone calendars: off.');
  lines.push(
    context.github.length
      ? `GitHub: ${context.github.filter((issue) => issue.state === 'open').length} open issues loaded from ${[...new Set(context.github.map((issue) => issue.repo))].join(', ')}.`
      : env.githubHistory ? 'GitHub: selected repositories available for history.' : 'GitHub: no issues loaded.'
  );
  return lines.join('\n');
}

export const todoDomain: AssistantDomain<TodoEnv> = {
  role: 'the to-do assistant in Patchwork, a mobile to-do app. You can see and change to-dos and lists, read the phone\'s calendars, and read or close GitHub issues',
  map,
  tools,
  historyLookup(previous) {
    const topic = previous?.request ?? '';
    if (/\bgithub\b|\bissues?\b|\S+\/\S+#\d+/i.test(topic)) return { tool: 'github_issues', args: { state: 'closed' } };
    if (/\b(calendar|events?|meetings?)\b/i.test(topic)) return null;
    return { tool: 'history', args: {} };
  },
  actions: `    {"type": "create_task", "title": "string", "notes": "markdown or null", "list": "a list name or null", "due": "YYYY-MM-DD, YYYY-MM-DDTHH:mm (local) or null", "start": "YYYY-MM-DDTHH:mm for a time block, with due as its end, or null", "reminder": "YYYY-MM-DDTHH:mm or null", "priority": "high|medium|low or null", "tags": ["string"], "subtasks": ["checklist item"], "parent": "a to-do ref or null", "repeat": "daily|weekly|monthly|yearly|weekdays|every N days|null"},
    {"type": "update_task", "ref": "T1", "title": "string or null", "notes": "markdown or null", "due": "date, datetime, \\"none\\" to clear, or null", "start": "datetime, \\"none\\" or null", "reminder": "datetime, \\"none\\" or null", "priority": "high|medium|low|none or null", "addTags": ["string"], "removeTags": ["string"], "pinned": "true, false or null", "repeat": "as above, \\"none\\" to stop, or null"},
    {"type": "set_done", "refs": ["T1"], "done": true},
    {"type": "move_list", "refs": ["T1"], "list": "a list name"},
    {"type": "delete_task", "refs": ["T1"]},
    {"type": "open", "refs": ["T1"]},
    {"type": "create_list", "name": "string"},
    {"type": "rename_list", "list": "a list name", "name": "new name"},
    {"type": "github_state", "refs": ["owner/repo#12"], "state": "closed|open"}`,
  rules: `- "Add", "remind me", "I need to" is create_task. Split a ramble into one to-do per thing to do.
- "Tick off", "done", "finished" is set_done. "Reopen", "undo" is set_done with done false.
- "Move to <list>" is move_list. "Push to tomorrow", "reschedule" is update_task with a new due.
- "Block time", "schedule it at 3" is a time block: start and due. Check free_time first when the user asks to fit things in.
- Turning a GitHub issue into a to-do is create_task with the issue's URL in the notes.
- Only delete when the user clearly says delete, remove, clear or get rid of. "Clear finished" means delete done to-dos.
- One action can cover many refs (set_done, move_list, delete_task, open, github_state).
- "Show me", "open", "pull up" is an "open" action.
- Use a plain date for a day with no time. Use existing tags and list names when they fit.`,
};
