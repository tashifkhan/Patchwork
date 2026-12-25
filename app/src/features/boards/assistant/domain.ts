import { fetchJiraHistory, fetchJiraChanges, fetchJiraIssue, searchJiraIssues } from '@/api/jira';
import { arg, rows, score, words, type AssistantDomain, type LookupTool } from '@/features/assistant/engine';
import { RANGE_HINT, inRange, readRange, stamp } from '@/features/assistant/ranges';
import type { JiraCredentials } from '@/lib/credentials-types';

import type { BoardAssistantContext, ContextIssue } from './plan';

/** What the Jira assistant's tools read from: the loaded board, plus Jira for details and wider search. */
export interface JiraEnv {
  context: BoardAssistantContext;
  credentials: JiraCredentials;
  now?: Date;
}

const ROWS = 25;

/** One issue as one line. */
export function issueRow(issue: ContextIssue): (string | undefined | false)[] {
  const done = issue.subtasks.filter((sub) => sub.done).length;
  return [
    issue.key,
    issue.summary,
    issue.column ?? issue.status,
    issue.type,
    issue.priority,
    issue.assignee ? `@${issue.assignee}` : 'unassigned',
    issue.sprint,
    issue.labels.length ? issue.labels.map((label) => `#${label}`).join(' ') : undefined,
    issue.due ? `due ${issue.due}` : undefined,
    issue.subtasks.length ? `${done}/${issue.subtasks.length} sub-tasks` : undefined,
  ];
}

function matchesPerson(issue: ContextIssue, who: string, env: JiraEnv) {
  const lower = who.toLowerCase();
  if (['me', 'mine', 'myself'].includes(lower)) return issue.assignee === env.context.me.displayName;
  if (['none', 'nobody', 'unassigned'].includes(lower)) return !issue.assignee;
  return !!issue.assignee && issue.assignee.toLowerCase().includes(lower);
}

const tools: LookupTool<JiraEnv>[] = [
  {
    name: 'history',
    args: `query?: string, range?: ${RANGE_HINT}, includeOpen?: boolean, offset?: number`,
    about: 'Past board issues across sprints within the configured scope. Defaults to done, filtered by resolution date. Set includeOpen for all statuses by update date. Pages of 30.',
    async run(args, env) {
      const rangeText = arg.text(args, 'range');
      const range = readRange(rangeText, env.now);
      if (rangeText && !range) return `Unknown range. Use ${RANGE_HINT}.`;
      const offset = arg.number(args, 'offset', 0, 100000);
      const { issues, total } = await fetchJiraHistory(env.credentials, env.context.boardId, env.context.scope, {
        offset, query: arg.text(args, 'query'), includeOpen: arg.bool(args, 'includeOpen') ?? false,
        from: range?.from ? stamp(range.from.toISOString())?.slice(0, 10) : undefined,
        until: range ? stamp(range.to.toISOString())?.slice(0, 10) : undefined,
      });
      return `Scope: ${env.context.scope}. Offset ${offset}, ${issues.length} of ${total ?? 'unknown total'} by latest update.\n` +
        rows(issues.map((issue) => [issue.key, issue.summary, issue.statusName, issue.sprint?.name,
          issue.resolved ? `resolved ${stamp(issue.resolved)}` : issue.updated && `updated ${stamp(issue.updated)}`]), issues.length, 30);
    },
  },
  {
    name: 'issue_changes',
    args: 'key: string, offset?: number',
    about: 'Jira issue changelog, including status and assignee changes, oldest first. Pages of 20.',
    async run(args, env) {
      const key = arg.text(args, 'key') ?? '';
      const offset = arg.number(args, 'offset', 0, 100000);
      const { values, total } = await fetchJiraChanges(env.credentials, key, offset);
      return `${key}: ${total} change groups, offset ${offset}.\n` + rows(values.map((event) => [
        stamp(event.created), event.author?.displayName,
        ...event.items.map((item) => `${item.field}: ${item.fromString?.slice(0, 120) ?? '(empty)'} to ${item.toString?.slice(0, 120) ?? '(empty)'}`),
      ]), values.length, 20);
    },
  },
  {
    name: 'find_issues',
    args: 'query: string, limit?: number',
    about: 'issues on this board whose key, summary, labels or sub-tasks match the words, best first.',
    run(args, env) {
      const query = words(arg.text(args, 'query') ?? '');
      const found = env.context.issues
        .map((issue) => ({
          issue,
          score: score(`${issue.key} ${issue.summary} ${issue.labels.join(' ')} ${issue.subtasks.map((sub) => sub.summary).join(' ')}`, query),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
      return rows(found.map((entry) => issueRow(entry.issue)), found.length, arg.number(args, 'limit', ROWS, 60));
    },
  },
  {
    name: 'issues_where',
    args: `column?: string, assignee?: "me" | "none" | name, sprint?: string, label?: string, type?: string, priority?: string, due?: ${RANGE_HINT}, limit?: number`,
    about: 'issues on this board matching every filter given.',
    run(args, env) {
      const column = arg.text(args, 'column')?.toLowerCase();
      const assignee = arg.text(args, 'assignee');
      const sprint = arg.text(args, 'sprint')?.toLowerCase();
      const label = arg.text(args, 'label')?.replace(/^#/, '').toLowerCase();
      const type = arg.text(args, 'type')?.toLowerCase();
      const priority = arg.text(args, 'priority')?.toLowerCase();
      const dueText = arg.text(args, 'due');
      const due = dueText ? readRange(dueText, env.now) : null;
      if (dueText && !due) return `Unknown range. Use ${RANGE_HINT}.`;
      const found = env.context.issues.filter(
        (issue) =>
          (!column || (issue.column ?? '').toLowerCase() === column) &&
          (!assignee || matchesPerson(issue, assignee, env)) &&
          (!sprint || (issue.sprint ?? '').toLowerCase().includes(sprint)) &&
          (!label || issue.labels.some((candidate) => candidate.toLowerCase() === label)) &&
          (!type || (issue.type ?? '').toLowerCase() === type) &&
          (!priority || (issue.priority ?? '').toLowerCase() === priority) &&
          (!due || (!!issue.due && inRange(new Date(`${issue.due}T12:00:00`), due)))
      );
      return rows(found.map(issueRow), found.length, arg.number(args, 'limit', 40, 80));
    },
  },
  {
    name: 'get_issues',
    args: 'keys: string[]',
    about: 'full details of up to 5 issues from Jira: description, reporter, components, sub-tasks.',
    async run(args, env) {
      const raw = Array.isArray(args.keys) ? args.keys : [args.keys ?? args.key];
      const keys = raw.map((key) => String(key ?? '').trim().toUpperCase()).filter(Boolean).slice(0, 5);
      const parts = await Promise.all(
        keys.map(async (key) => {
          try {
            const issue = await fetchJiraIssue(env.credentials, key);
            const loaded = env.context.issues.find((candidate) => candidate.key === key);
            const description = issue.description.trim();
            return [
              loaded ? issueRow(loaded).filter(Boolean).join(' | ') : `${issue.key} | ${issue.summary} | ${issue.status.name}`,
              issue.reporter ? `reporter: ${issue.reporter.displayName}` : '',
              issue.components.length ? `components: ${issue.components.map((component) => component.name).join(', ')}` : '',
              `description: ${description ? (description.length > 1200 ? `${description.slice(0, 1200)}…` : description) : '(none)'}`,
              ...(loaded?.subtasks ?? []).map((sub) => `  - [${sub.done ? 'x' : ' '}] ${sub.key} ${sub.summary}`),
            ]
              .filter(Boolean)
              .join('\n');
          } catch (error) {
            return `${key}: ${error instanceof Error ? error.message : 'could not load'}`;
          }
        })
      );
      return parts.join('\n\n');
    },
  },
  {
    name: 'search_jira',
    args: 'query: string',
    about: 'search the whole Jira site, beyond this board (other projects, older work). Read only.',
    async run(args, env) {
      const query = arg.text(args, 'query');
      if (!query) return 'Give some words to search for.';
      const found = await searchJiraIssues(env.credentials, query, 20);
      return rows(
        found.map((issue) => [issue.key, issue.summary, issue.statusName, issue.typeName, issue.assignee ? `@${issue.assignee.displayName}` : 'unassigned']),
        found.length,
        20
      );
    },
  },
];

/** Names and counts, always sent: the board's shape without its issues. */
function map(env: JiraEnv): string {
  const { context } = env;
  const issues = context.issues;
  const today = new Date(env.now ?? new Date());
  today.setHours(0, 0, 0, 0);
  const overdue = issues.filter((issue) => issue.due && new Date(`${issue.due}T23:59:00`) < today && issue.column !== context.columns.at(-1));
  const labels = new Map<string, number>();
  for (const issue of issues) for (const label of issue.labels) labels.set(label, (labels.get(label) ?? 0) + 1);
  const mine = issues.filter((issue) => issue.assignee === context.me.displayName);
  return [
    `Board: ${JSON.stringify(context.boardName)}, project ${context.projectKey ?? 'unknown'}, showing ${context.view}. ${issues.length} issues loaded.`,
    `Signed-in user ("me"): ${context.me.displayName}. Assigned to me: ${mine.length}. Unassigned: ${issues.filter((issue) => !issue.assignee).length}. Overdue: ${overdue.length}.`,
    `Columns in order (name | issues): ${context.columns.map((column) => `${column} | ${issues.filter((issue) => issue.column === column).length}`).join('; ')}`,
    context.hasSprints ? `Open sprints: ${context.sprints.map((sprint) => `${sprint.name} (id ${sprint.id}, ${sprint.state})`).join('; ')}` : 'This board has no sprints.',
    `People on the board: ${context.people.map((person) => person.displayName).join(', ') || 'none yet'}`,
    labels.size ? `Labels: ${[...labels].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([label]) => `#${label}`).join(' ')}` : '',
    mine.length && mine.length <= 10 ? `My issues:\n${rows(mine.map(issueRow), mine.length, 10)}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export const jiraDomain: AssistantDomain<JiraEnv> = {
  role: 'the Jira board assistant in Patchwork, a mobile app for Jira boards. You work on one board, and can search the rest of the Jira site',
  map,
  tools,
  actions: `    {"type": "create_issue", "summary": "string", "description": "markdown or null", "issueType": "Task|Bug|Story|… or null", "priority": "Highest|High|Medium|Low|Lowest or null", "labels": ["string"], "dueDate": "YYYY-MM-DD or null", "column": "a column name or null", "sprint": "a sprint id, \\"active\\", \\"backlog\\" or null", "assignee": "\\"me\\", \\"none\\", a person's name, or null", "subtasks": ["sub-task summary"]},
    {"type": "create_subtask", "parent": "ISSUE-KEY", "summary": "string", "description": "markdown or null", "assignee": "… or null"},
    {"type": "move_column", "keys": ["ISSUE-KEY"], "column": "a column name"},
    {"type": "move_sprint", "keys": ["ISSUE-KEY"], "sprint": "a sprint id or \\"backlog\\""},
    {"type": "update_issue", "key": "ISSUE-KEY", "summary": "string or null", "description": "markdown or null", "priority": "… or null", "addLabels": ["string"], "removeLabels": ["string"], "dueDate": "YYYY-MM-DD, \\"none\\" to clear, or null"},
    {"type": "assign", "keys": ["ISSUE-KEY"], "assignee": "\\"me\\", \\"none\\" or a person's name"},
    {"type": "set_done", "keys": ["ISSUE-KEY"], "done": true},
    {"type": "make_subtask", "key": "ISSUE-KEY", "parent": "ISSUE-KEY"},
    {"type": "promote_subtask", "key": "SUBTASK-KEY"},
    {"type": "delete_issue", "key": "ISSUE-KEY"},
    {"type": "open", "keys": ["ISSUE-KEY"]}`,
  rules: `- Match spoken references ("the login bug", "my in-progress ones") to issues with find_issues or issues_where. Use keys the user said directly.
- Column names must be exactly from the column list. Sprint ids must be from the open sprints.
- "Open", "show me", "pull up", "let me review" means an "open" action with those keys.
- "Move X to Done/In Progress" is move_column. "Move X to next sprint/backlog" is move_sprint. "Move X under Y", "make X a sub-task of Y" is make_subtask. "Make X its own issue" is promote_subtask.
- Ticking off a sub-task is set_done. Breaking work into steps is create_subtask (one per step) or create_issue with subtasks. Read the issue with get_issues first when the steps depend on its description.
- One action can cover many keys (move_column, move_sprint, assign, set_done, open).
- Only delete when the user clearly says delete or remove from Jira.`,
};
