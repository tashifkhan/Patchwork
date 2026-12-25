import type { JiraCredentials } from '@/lib/credentials-types';
import { JiraClient, JiraError, avatar } from '@/api/jira/client';

export const ISSUE_FIELDS = 'summary,status,priority,assignee,issuetype,labels,duedate,sprint,closedSprints,subtasks';

const MAX_BOARD_PAGES = 6;

const MAX_ISSUE_PAGES = 4;

export interface JiraBoard {
  id: number;
  /** Which connected Jira login the board was listed under. */
  accountId: string;
  name: string;
  type: 'scrum' | 'kanban' | 'simple' | string;
  projectKey?: string;
  projectName?: string;
  projectAvatarUrl?: string;
}

export interface JiraIssue {
  id: string;
  key: string;
  summary: string;
  statusId: string;
  statusName: string;
  /** new / indeterminate / done */
  statusCategory: string;
  /** The issue's sub-tasks, as Jira lists them on the parent. */
  subtasks?: { key: string; title: string; done: boolean }[];
  typeName?: string;
  typeIconUrl?: string;
  priorityName?: string;
  priorityIconUrl?: string;
  assignee?: { accountId: string; displayName: string; avatarUrl?: string };
  labels: string[];
  duedate?: string | null;
  /**
   * The sprint the issue is in; null when it sits in the backlog. Done work
   * from a finished sprint keeps that sprint (state `closed`).
   */
  sprint?: { id: number; name: string; state: JiraSprint['state'] } | null;
}

/** Scrum boards and team-managed ("simple") boards can have sprints; kanban boards cannot. */
export function boardHasSprints(board: Pick<JiraBoard, 'type'>): boolean {
  return board.type !== 'kanban';
}

export interface JiraColumn {
  /** Column name doubles as its id; Jira columns have no id of their own. */
  name: string;
  statusIds: string[];
  issues: JiraIssue[];
}

/** Which issues on a board load: assigned to you, reported by you, either, or every issue. */
export type JiraIssueScope = 'assigned' | 'reported' | 'either' | 'all';

const SCOPE_JQL: Record<JiraIssueScope, string> = {
  assigned: 'assignee = currentUser()',
  reported: 'reporter = currentUser()',
  either: '(assignee = currentUser() OR reporter = currentUser())',
  all: '',
};

export interface JiraSprint {
  id: number;
  name: string;
  state: 'active' | 'future' | 'closed';
  startDate?: string;
  endDate?: string;
  goal?: string;
}

/**
 * Which slice of a board to show. Scrum boards default to the active sprint,
 * like Jira's Board view; `backlog` is everything in no open sprint. `board`
 * is every issue (kanban boards, or scrum boards without sprints).
 */
export type JiraBoardView = { kind: 'sprint'; sprintId: number } | { kind: 'backlog' } | { kind: 'board' };

/** A stable string for a view, for query keys and saved choices. */
export function jiraViewKey(view: JiraBoardView | undefined): string {
  if (!view) return 'default';
  return view.kind === 'sprint' ? `sprint:${view.sprintId}` : view.kind;
}

export function parseJiraViewKey(key: string | undefined): JiraBoardView | undefined {
  if (key === 'backlog' || key === 'board') return { kind: key };
  const match = key ? /^sprint:(\d+)$/.exec(key) : null;
  return match ? { kind: 'sprint', sprintId: Number(match[1]) } : undefined;
}

export interface JiraBoardDetail {
  scope?: JiraIssueScope;
  board: JiraBoard;
  columns: JiraColumn[];
  /** The sprint shown, when the view is a sprint. */
  sprint?: JiraSprint;
  /** The view actually shown (the default resolved). */
  view: JiraBoardView;
  /** Open sprints, active first (scrum boards only). */
  sprints: JiraSprint[];
}

// ── Boards ─────────────────────────────────────────────────────────────

interface ApiBoard {
  id: number;
  name: string;
  type: string;
  location?: {
    projectKey?: string;
    projectName?: string;
    displayName?: string;
    avatarURI?: string;
  };
}

function toBoard(creds: JiraCredentials, raw: ApiBoard): JiraBoard {
  const site = creds.site;
  const avatarUri = raw.location?.avatarURI;
  return {
    id: raw.id,
    accountId: creds.id,
    name: raw.name,
    type: raw.type,
    projectKey: raw.location?.projectKey,
    projectName: raw.location?.projectName ?? raw.location?.displayName,
    projectAvatarUrl: avatarUri
      ? avatarUri.startsWith('http')
        ? avatarUri
        : `${site}${avatarUri}`
      : undefined,
  };
}

export async function fetchJiraBoards(creds: JiraCredentials): Promise<JiraBoard[]> {
  const client = new JiraClient(creds);
  const boards: JiraBoard[] = [];
  let startAt = 0;
  for (let page = 0; page < MAX_BOARD_PAGES; page += 1) {
    const data = await client.request<{ values?: ApiBoard[]; isLast?: boolean; maxResults?: number }>(
      'GET',
      `/rest/agile/1.0/board?startAt=${startAt}&maxResults=50`
    );
    const values = data?.values ?? [];
    boards.push(...values.map((value) => toBoard(creds, value)));
    if (data?.isLast !== false || values.length === 0) break;
    startAt += values.length;
  }
  return boards;
}

export interface ApiIssue {
  id: string;
  key: string;
  fields?: {
    updated?: string;
    resolutiondate?: string | null;
    summary?: string;
    status?: { id?: string; name?: string; statusCategory?: { key?: string } };
    priority?: { name?: string; iconUrl?: string } | null;
    assignee?: { accountId?: string; displayName?: string; avatarUrls?: unknown } | null;
    issuetype?: { name?: string; iconUrl?: string; subtask?: boolean };
    labels?: string[];
    duedate?: string | null;
    sprint?: ApiSprintRef | null;
    closedSprints?: (ApiSprintRef & { endDate?: string; completeDate?: string })[] | null;
    subtasks?: { key?: string; fields?: { summary?: string; status?: { statusCategory?: { key?: string } } } }[];
  };
}

interface ApiSprintRef {
  id: number;
  name: string;
  state?: string;
}

function sprintState(state: string | undefined): JiraSprint['state'] {
  return state === 'active' || state === 'closed' ? state : 'future';
}

/** The open sprint, else the last finished one for done work, else the backlog (null). */
function issueSprint(f: NonNullable<ApiIssue['fields']>): JiraIssue['sprint'] {
  if (f.sprint) return { id: f.sprint.id, name: f.sprint.name, state: sprintState(f.sprint.state) };
  if (f.status?.statusCategory?.key === 'done' && f.closedSprints?.length) {
    const last = [...f.closedSprints].sort((a, b) =>
      (b.completeDate ?? b.endDate ?? '').localeCompare(a.completeDate ?? a.endDate ?? '')
    )[0];
    return { id: last.id, name: last.name, state: 'closed' };
  }
  // Jira may leave the field out rather than send null; either way it is the
  // backlog. Boards without sprints ignore this (see `boardHasSprints`).
  return null;
}

export function toIssue(raw: ApiIssue): JiraIssue {
  const f = raw.fields ?? {};
  return {
    id: raw.id,
    key: raw.key,
    summary: f.summary ?? raw.key,
    statusId: f.status?.id ?? '',
    statusName: f.status?.name ?? '',
    statusCategory: f.status?.statusCategory?.key ?? 'new',
    subtasks: (f.subtasks ?? [])
      .filter((sub) => sub.key)
      .map((sub) => ({
        key: sub.key ?? '',
        title: sub.fields?.summary ?? sub.key ?? '',
        done: sub.fields?.status?.statusCategory?.key === 'done',
      })),
    typeName: f.issuetype?.name,
    typeIconUrl: f.issuetype?.iconUrl,
    priorityName: f.priority?.name,
    priorityIconUrl: f.priority?.iconUrl,
    assignee: f.assignee?.accountId
      ? {
          accountId: f.assignee.accountId,
          displayName: f.assignee.displayName ?? '',
          avatarUrl: avatar(f.assignee.avatarUrls),
        }
      : undefined,
    labels: f.labels ?? [],
    duedate: f.duedate ?? null,
    sprint: issueSprint(f),
  };
}

async function pagedIssues(client: JiraClient, basePath: string): Promise<JiraIssue[]> {
  const issues: JiraIssue[] = [];
  let startAt = 0;
  const join = basePath.includes('?') ? '&' : '?';
  for (let page = 0; page < MAX_ISSUE_PAGES; page += 1) {
    const data = await client.request<{ issues?: ApiIssue[]; total?: number }>(
      'GET',
      `${basePath}${join}fields=${ISSUE_FIELDS}&startAt=${startAt}&maxResults=100`
    );
    const batch = (data?.issues ?? []).filter((issue) => !issue.fields?.issuetype?.subtask);
    issues.push(...batch.map(toIssue));
    const fetched = data?.issues?.length ?? 0;
    startAt += fetched;
    if (fetched === 0 || (data?.total != null && startAt >= data.total)) break;
  }
  return issues;
}

// ── Search ─────────────────────────────────────────────────────────────

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/i;

/**
 * JQL for a free-text search. Jira's text search is Lucene underneath, so its
 * reserved characters are dropped rather than escaped, and the last word gets a
 * trailing `*` so "login cra" finds "login crashes". A query shaped like an issue
 * key also matches that key exactly.
 */
function jiraSearchClause(query: string, includeKey: boolean): string | null {
  const clean = query
    .replace(/[+\-&|!(){}[\]^~*?\\/:"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;
  const text = `text ~ "${clean}*"`;
  const key = query.trim().toUpperCase();
  const where = includeKey && ISSUE_KEY.test(key) ? `(key = "${key}" OR ${text})` : text;
  return where;
}

export function jiraSearchJql(query: string, includeKey = true): string | null {
  const where = jiraSearchClause(query, includeKey);
  return where ? `${where} ORDER BY updated DESC` : null;
}

/**
 * Issues on one Jira login that match `query`, newest first. Uses the
 * `/search/jql` endpoint, which replaced `/search` on Jira Cloud.
 */
export async function searchJiraIssues(
  creds: JiraCredentials,
  query: string,
  limit = 20,
  signal?: AbortSignal,
): Promise<JiraIssue[]> {
  const client = new JiraClient(creds);
  const run = async (jql: string) => {
    const data = await client.request<{ issues?: ApiIssue[] }>(
      'GET',
      `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${ISSUE_FIELDS}&maxResults=${limit}`,
      undefined,
      signal,
    );
    return (data?.issues ?? []).map(toIssue);
  };
  const jql = jiraSearchJql(query);
  if (!jql) return [];
  try {
    return await run(jql);
  } catch (error) {
    // `key = X` is a 400 when the project does not exist on this site; retry as plain text.
    const plain = jiraSearchJql(query, false);
    if (error instanceof JiraError && error.status === 400 && plain && plain !== jql) return run(plain);
    throw error;
  }
}

/** Keep the board filter and account scope, without the live view's sprint or age limit. */
export async function fetchJiraHistory(
  creds: JiraCredentials, boardId: number, scope: JiraIssueScope,
  options: { offset: number; query?: string; from?: string; until?: string; includeOpen: boolean }
) {
  const text = options.query && jiraSearchClause(options.query, false);
  const date = options.includeOpen ? 'updated' : 'resolved';
  const clauses = [SCOPE_JQL[scope], !options.includeOpen && 'statusCategory = Done', text];
  for (const [op, value] of [['>=', options.from], ['<', options.until]]) {
    if (!value) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid date.');
    clauses.push(`${date} ${op} "${value}"`);
  }
  const jql = `${clauses.filter(Boolean).join(' AND ')} ORDER BY updated DESC, key DESC`.trim();
  const data = await new JiraClient(creds).request<{ issues: ApiIssue[]; total?: number }>(
    'GET', `/rest/agile/1.0/board/${boardId}/issue?jql=${encodeURIComponent(jql)}&fields=summary,status,sprint,closedSprints,resolutiondate,updated&startAt=${options.offset}&maxResults=30`
  );
  return {
    total: data.total,
    issues: data.issues.map((raw) => ({ ...toIssue(raw), resolved: raw.fields?.resolutiondate, updated: raw.fields?.updated })),
  };
}

export async function fetchJiraChanges(creds: JiraCredentials, key: string, offset: number) {
  if (!ISSUE_KEY.test(key)) throw new Error('Give a Jira issue key.');
  return new JiraClient(creds).request<{
    total: number;
    values: { created: string; author?: { displayName?: string }; items: { field: string; fromString?: string; toString?: string }[] }[];
  }>('GET', `/rest/api/3/issue/${key}/changelog?startAt=${offset}&maxResults=20`);
}

/** The JQL a board loads with. Kanban boards drop work finished over two weeks ago. */
export function jiraBoardJql(scope: JiraIssueScope, sprint: boolean): string {
  const mine = SCOPE_JQL[scope];
  if (sprint) return mine;
  const recent = '(statusCategory != Done OR updated >= -14d)';
  return mine ? `${mine} AND ${recent}` : recent;
}

/**
 * A board as columns of your issues (see `JiraIssueScope`). Scrum boards show
 * their active sprint, like the Jira app; kanban boards hide work that has
 * been done for two weeks.
 */
export async function fetchJiraBoardDetail(
  creds: JiraCredentials,
  board: JiraBoard,
  scope: JiraIssueScope = 'assigned',
  requested?: JiraBoardView
): Promise<JiraBoardDetail> {
  const client = new JiraClient(creds);
  const [config, sprints] = await Promise.all([
    client.request<{
      columnConfig?: { columns?: { name: string; statuses?: { id: string }[] }[] };
    }>('GET', `/rest/agile/1.0/board/${board.id}/configuration`),
    boardHasSprints(board) ? fetchJiraSprints(creds, board.id) : Promise.resolve([] as JiraSprint[]),
  ]);
  const columns = (config?.columnConfig?.columns ?? [])
    .map((column) => ({
      name: column.name,
      statusIds: (column.statuses ?? []).map((status) => String(status.id)),
    }))
    // Jira's hidden "Backlog" column on kanban boards has no statuses mapped.
    .filter((column) => column.statusIds.length > 0);

  const view = resolveJiraView(board, sprints, requested);
  const sprint = view.kind === 'sprint' ? sprints.find((candidate) => candidate.id === view.sprintId) : undefined;

  // Jira does the filtering, so other people's issues are never downloaded
  // unless you ask for all of them. A sprint or the backlog is already
  // bounded; the whole board also hides work done over two weeks ago.
  const jql = jiraBoardJql(scope, view.kind !== 'board');
  const base =
    view.kind === 'sprint'
      ? `/rest/agile/1.0/board/${board.id}/sprint/${view.sprintId}/issue`
      : view.kind === 'backlog'
        ? `/rest/agile/1.0/board/${board.id}/backlog`
        : `/rest/agile/1.0/board/${board.id}/issue`;
  const issues = await pagedIssues(client, jql ? `${base}?jql=${encodeURIComponent(jql)}` : base);

  return {
    board,
    scope,
    sprint,
    view,
    sprints,
    columns: columns.map((column) => ({
      ...column,
      issues: issues.filter((issue) => column.statusIds.includes(issue.statusId)),
    })),
  };
}

/**
 * The view to load. Every board opens on all its issues (`board`), which the
 * board screen groups by sprint. A saved sprint that has since closed falls
 * back to that too.
 */
export function resolveJiraView(
  board: Pick<JiraBoard, 'type'>,
  sprints: JiraSprint[],
  requested?: JiraBoardView
): JiraBoardView {
  if (!boardHasSprints(board)) return { kind: 'board' };
  if (requested?.kind === 'backlog') return requested;
  if (requested?.kind === 'sprint' && sprints.some((sprint) => sprint.id === requested.sprintId)) return requested;
  return { kind: 'board' };
}

/** Open sprints on a scrum board: active first, then upcoming, each in Jira's order. */
export async function fetchJiraSprints(creds: JiraCredentials, boardId: number): Promise<JiraSprint[]> {
  const client = new JiraClient(creds);
  const sprints: JiraSprint[] = [];
  let startAt = 0;
  try {
    for (let page = 0; page < 4; page += 1) {
      const data = await client.request<{
        values?: { id: number; name: string; state: string; startDate?: string; endDate?: string; goal?: string }[];
        isLast?: boolean;
      }>('GET', `/rest/agile/1.0/board/${boardId}/sprint?state=active,future&startAt=${startAt}&maxResults=50`);
      const values = data?.values ?? [];
      sprints.push(
        ...values.map((value) => ({
          id: value.id,
          name: value.name,
          state: (value.state === 'active' || value.state === 'closed' ? value.state : 'future') as JiraSprint['state'],
          startDate: value.startDate,
          endDate: value.endDate,
          goal: value.goal || undefined,
        }))
      );
      if (data?.isLast !== false || values.length === 0) break;
      startAt += values.length;
    }
  } catch (error) {
    // Boards with sprints turned off answer 400.
    if (error instanceof JiraError && error.status === 400) return [];
    throw error;
  }
  return [...sprints.filter((s) => s.state === 'active'), ...sprints.filter((s) => s.state !== 'active')];
}

/** Move issues into a sprint, or back to the backlog (null). */
export async function moveJiraIssuesToSprint(
  creds: JiraCredentials,
  keys: string[],
  sprintId: number | null
): Promise<void> {
  const client = new JiraClient(creds);
  if (sprintId == null) {
    await client.request('POST', '/rest/agile/1.0/backlog/issue', { issues: keys });
  } else {
    await client.request('POST', `/rest/agile/1.0/sprint/${sprintId}/issue`, { issues: keys });
  }
}

export interface JiraIssueSprintInfo {
  /** The open sprint the issue is in; null when it sits in the backlog. */
  sprint: JiraSprint | null;
  /**
   * A board whose sprints the issue can move between: the board its sprint
   * was made on, else the first scrum board of its project. Undefined when
   * neither exists.
   */
  boardId?: number;
}

type ApiAgileSprint = { id: number; name: string; state: string; originBoardId?: number; endDate?: string; completeDate?: string };

/** Which open sprint an issue is in, and which board's sprints it can move to. */
export async function fetchJiraIssueSprint(creds: JiraCredentials, key: string): Promise<JiraIssueSprintInfo> {
  const client = new JiraClient(creds);
  const data = await client.request<{
    fields?: {
      sprint?: ApiAgileSprint | null;
      closedSprints?: ApiAgileSprint[] | null;
      project?: { key?: string } | null;
    };
  }>('GET', `/rest/agile/1.0/issue/${encodeURIComponent(key)}?fields=sprint,closedSprints,project`);
  const raw = data?.fields?.sprint;
  const sprint: JiraSprint | null =
    raw && raw.state !== 'closed'
      ? { id: raw.id, name: raw.name, state: raw.state === 'active' ? 'active' : 'future' }
      : null;
  const closed = [...(data?.fields?.closedSprints ?? [])].sort((a, b) =>
    (b.completeDate ?? b.endDate ?? '').localeCompare(a.completeDate ?? a.endDate ?? '')
  );
  let boardId = raw?.originBoardId ?? closed.find((entry) => entry.originBoardId)?.originBoardId;
  const project = data?.fields?.project?.key;
  if (boardId == null && project) {
    const boards = await client
      .request<{ values?: ApiBoard[] }>(
        'GET',
        `/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(project)}&maxResults=50`
      )
      .catch(() => undefined);
    boardId = (boards?.values ?? []).find((board) => boardHasSprints(board))?.id;
  }
  return { sprint, boardId };
}

/** "5 days left", "Ends today", "Starts Mon 10 Nov" for a sprint chip or subtitle. */
export function sprintTiming(sprint: JiraSprint, now = Date.now()): string | undefined {
  const day = 86_400_000;
  if (sprint.state === 'active' && sprint.endDate) {
    const left = Math.ceil((Date.parse(sprint.endDate) - now) / day);
    if (Number.isNaN(left)) return undefined;
    if (left < 0) return 'Overdue';
    if (left === 0) return 'Ends today';
    return `${left} day${left === 1 ? '' : 's'} left`;
  }
  if (sprint.state === 'future' && sprint.startDate) {
    const start = new Date(sprint.startDate);
    if (Number.isNaN(start.getTime())) return undefined;
    return `Starts ${start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`;
  }
  return sprint.state === 'future' ? 'Not started' : undefined;
}

// ── Changes ────────────────────────────────────────────────────────────

/** Move an issue to a column by applying the workflow transition that lands there. */
export async function transitionJiraIssue(
  creds: JiraCredentials,
  issueKey: string,
  target: Pick<JiraColumn, 'name' | 'statusIds'>
): Promise<void> {
  const client = new JiraClient(creds);
  const data = await client.request<{ transitions?: { id: string; to?: { id?: string } }[] }>(
    'GET',
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`
  );
  const transition = data?.transitions?.find(
    (candidate) => candidate.to?.id != null && target.statusIds.includes(String(candidate.to.id))
  );
  if (!transition) {
    throw new JiraError(`Your Jira workflow has no way to move ${issueKey} to ${target.name}.`);
  }
  await client.request('POST', `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`, {
    transition: { id: transition.id },
  });
}

/**
 * Re-rank an issue on its board: just above `before`, or just below `after`.
 * Needs the board's ranking field, which every Jira Software board has.
 */
export async function rankJiraIssue(
  creds: JiraCredentials,
  issueKey: string,
  position: { before: string } | { after: string }
): Promise<void> {
  await new JiraClient(creds).request('PUT', '/rest/agile/1.0/issue/rank', {
    issues: [issueKey],
    ...('before' in position ? { rankBeforeIssue: position.before } : { rankAfterIssue: position.after }),
  });
}
