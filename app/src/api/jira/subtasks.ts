import { markdownToAdf } from '@/lib/adf';
import type { JiraCredentials } from '@/lib/credentials-types';
import { applyJiraTransition, assignJiraIssue, defaultIssueType, fetchJiraIssueTypes, fetchJiraTransitions, type JiraIssueType } from '@/api/jira/issues';
import { JiraClient, JiraError } from '@/api/jira/client';
import { ISSUE_FIELDS, jiraSearchJql, toIssue, type ApiIssue, type JiraIssue } from '@/api/jira/boards';

/** Sub-task types a project allows. Empty when sub-tasks are switched off there. */
export async function fetchJiraSubtaskTypes(creds: JiraCredentials, projectKey: string): Promise<JiraIssueType[]> {
  const meta = await new JiraClient(creds).request<{
    issueTypes?: { id: string; name: string; subtask?: boolean; iconUrl?: string }[];
    values?: { id: string; name: string; subtask?: boolean; iconUrl?: string }[];
  }>('GET', `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`);
  return (meta?.issueTypes ?? meta?.values ?? [])
    .filter((type) => type.subtask)
    .map(({ id, name, iconUrl }) => ({ id, name, iconUrl }));
}

/** The project key in an issue key: "NOVA-31" is in NOVA. */
export function projectOfKey(key: string): string {
  return key.replace(/-\d+$/, '').toUpperCase();
}

export interface JiraSubtaskCreate {
  parentKey: string;
  summary: string;
  /** Markdown. */
  description?: string;
  /** Someone to assign; null for nobody. Left out, the connected user gets it. */
  assigneeId?: string | null;
  priorityId?: string;
  labels?: string[];
  duedate?: string | null;
}

/** Add a sub-task under `parentKey`, in the parent's project. */
export async function createJiraSubtask(
  creds: JiraCredentials,
  input: JiraSubtaskCreate
): Promise<{ id: string; key: string }> {
  const summary = input.summary.trim();
  if (!summary) throw new JiraError('A sub-task needs a summary.');
  const project = projectOfKey(input.parentKey);
  const type = (await fetchJiraSubtaskTypes(creds, project))[0];
  if (!type) throw new JiraError(`Sub-tasks are switched off in ${project}.`);
  const description = input.description?.trim() ? markdownToAdf(input.description) : null;
  const labels = [...new Set((input.labels ?? []).map((label) => label.trim().replace(/\s+/g, '-')).filter(Boolean))];
  const fields: Record<string, unknown> = {
    project: { key: project },
    parent: { key: input.parentKey },
    summary,
    issuetype: { id: type.id },
    ...(description ? { description } : {}),
    ...(labels.length ? { labels } : {}),
    ...(input.priorityId ? { priority: { id: input.priorityId } } : {}),
    ...(input.duedate ? { duedate: input.duedate } : {}),
  };
  const assigneeId = input.assigneeId !== undefined ? input.assigneeId : creds.account.accountId;
  const client = new JiraClient(creds);
  try {
    return await client.request('POST', '/rest/api/3/issue', {
      fields: { ...fields, ...(assigneeId ? { assignee: { accountId: assigneeId } } : {}) },
    });
  } catch (error) {
    // Some create screens leave out the assignee; create, then assign.
    if (!(error instanceof JiraError) || error.status !== 400 || !assigneeId) throw error;
    const created = await client.request<{ id: string; key: string }>('POST', '/rest/api/3/issue', { fields });
    await assignJiraIssue(creds, created.key, assigneeId).catch(() => {});
    return created;
  }
}

/**
 * Tick an issue done, or reopen it, with the first transition that lands in a
 * done (or to-do) status. Jira has no "done" flag; it is the status category.
 */
export async function setJiraIssueDone(creds: JiraCredentials, key: string, done: boolean): Promise<void> {
  const transitions = await fetchJiraTransitions(creds, key);
  const pick =
    transitions.find((transition) => transition.to.category === (done ? 'done' : 'new')) ??
    (done ? undefined : transitions.find((transition) => transition.to.category === 'indeterminate'));
  if (!pick) {
    throw new JiraError(
      done ? `Your Jira workflow has no way to finish ${key} from here.` : `Your Jira workflow has no way to reopen ${key}.`
    );
  }
  await applyJiraTransition(creds, key, pick.id);
}

/**
 * Issues that can be a parent: standard issues (not sub-tasks), matching
 * `query`, the issue's own project first. An empty query lists recent ones.
 */
export async function searchJiraParentIssues(
  creds: JiraCredentials,
  input: { projectKey?: string; query: string; exclude?: string[] },
  signal?: AbortSignal
): Promise<JiraIssue[]> {
  const clauses = ['issuetype not in subTaskIssueTypes()'];
  if (input.projectKey) clauses.push(`project = "${input.projectKey.replace(/"/g, '')}"`);
  const text = jiraSearchJql(input.query);
  // jiraSearchJql ends in ORDER BY; keep only its condition.
  if (text) clauses.push(text.replace(/ ORDER BY .*$/, ''));
  const jql = `${clauses.join(' AND ')} ORDER BY updated DESC`;
  const data = await new JiraClient(creds).request<{ issues?: ApiIssue[] }>(
    'GET',
    `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=${ISSUE_FIELDS}&maxResults=30`,
    undefined,
    signal
  );
  const exclude = new Set((input.exclude ?? []).map((key) => key.toUpperCase()));
  return (data?.issues ?? []).map(toIssue).filter((issue) => !exclude.has(issue.key.toUpperCase()));
}

type BulkMoveTarget = { projectKey: string; issueTypeId: string; parentKey?: string };

/**
 * Jira's bulk move, for changes the edit API refuses: turning an issue into a
 * sub-task, or a sub-task back into an issue. Runs as a background job; this
 * waits for it (up to ~40 seconds) and reports what Jira said went wrong.
 */
async function bulkMoveJiraIssues(creds: JiraCredentials, keys: string[], target: BulkMoveTarget): Promise<void> {
  const client = new JiraClient(creds);
  const mapping = [target.projectKey, target.issueTypeId, target.parentKey].filter(Boolean).join(',');
  const started = await client.request<{ taskId?: string }>('POST', '/rest/api/3/bulk/issues/move', {
    sendBulkNotification: false,
    targetToSourcesMapping: {
      [mapping]: {
        inferClassificationDefaults: true,
        inferFieldDefaults: true,
        inferStatusDefaults: true,
        inferSubtaskTypeDefault: true,
        issueIdsOrKeys: keys,
      },
    },
  });
  if (!started?.taskId) throw new JiraError('Jira did not start the move.');
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, attempt < 5 ? 500 : 1000));
    const task = await client.request<{
      status?: string;
      failedAccessibleIssues?: Record<string, string[]>;
      invalidOrInaccessibleIssueCount?: number;
    }>('GET', `/rest/api/3/bulk/queue/${encodeURIComponent(started.taskId)}`);
    const status = task?.status ?? '';
    if (status === 'ENQUEUED' || status === 'RUNNING') continue;
    const failures = Object.entries(task?.failedAccessibleIssues ?? {}).flatMap(([, messages]) => messages);
    if (status !== 'COMPLETE' || failures.length || (task?.invalidOrInaccessibleIssueCount ?? 0) > 0) {
      throw new JiraError(failures[0] ?? `Jira could not move ${keys.join(', ')} (${status.toLowerCase() || 'unknown'}).`);
    }
    return;
  }
  throw new JiraError('Jira is still moving it. Pull to refresh in a minute.');
}

/**
 * Put `key` under `parentKey`. A sub-task changes parent; a standard issue
 * becomes a sub-task. Issues that have sub-tasks of their own can't, since
 * Jira only nests one level.
 */
export async function moveJiraIssueUnderParent(creds: JiraCredentials, key: string, parentKey: string): Promise<void> {
  if (key.toUpperCase() === parentKey.toUpperCase()) throw new JiraError('An issue cannot be its own parent.');
  const client = new JiraClient(creds);
  const current = await client.request<{
    fields?: { issuetype?: { id?: string; subtask?: boolean }; subtasks?: unknown[]; project?: { key?: string } };
  }>('GET', `/rest/api/3/issue/${encodeURIComponent(key)}?fields=issuetype,subtasks,project`);
  const parent = await client.request<{ fields?: { issuetype?: { subtask?: boolean }; project?: { key?: string } } }>(
    'GET',
    `/rest/api/3/issue/${encodeURIComponent(parentKey)}?fields=issuetype,project`
  );
  if (parent?.fields?.issuetype?.subtask) {
    throw new JiraError(`${parentKey} is a sub-task itself. Jira only nests sub-tasks one level deep.`);
  }
  const f = current?.fields ?? {};
  if (!f.issuetype?.subtask && (f.subtasks?.length ?? 0) > 0) {
    throw new JiraError(`${key} has sub-tasks of its own, so it can't become a sub-task. Move those first.`);
  }
  const parentProject = parent?.fields?.project?.key ?? projectOfKey(parentKey);
  if (f.issuetype?.subtask && f.project?.key === parentProject) {
    // Same project: newer Jira sites take a plain parent change.
    try {
      await client.request('PUT', `/rest/api/3/issue/${encodeURIComponent(key)}`, {
        fields: { parent: { key: parentKey } },
      });
      return;
    } catch (error) {
      if (!(error instanceof JiraError) || error.status !== 400) throw error;
    }
  }
  const sameType = f.issuetype?.subtask && f.project?.key === parentProject ? f.issuetype.id : undefined;
  const typeId = sameType ?? (await fetchJiraSubtaskTypes(creds, parentProject))[0]?.id;
  if (!typeId) throw new JiraError(`Sub-tasks are switched off in ${parentProject}.`);
  await bulkMoveJiraIssues(creds, [key], { projectKey: parentProject, issueTypeId: typeId, parentKey });
}

/** Turn a sub-task into a standard issue in its project (Task unless `issueTypeId` says otherwise). */
export async function promoteJiraSubtask(creds: JiraCredentials, key: string, issueTypeId?: string): Promise<void> {
  const project = projectOfKey(key);
  const typeId = issueTypeId ?? defaultIssueType(await fetchJiraIssueTypes(creds, project))?.id;
  if (!typeId) throw new JiraError(`Jira lists no issue types you can use in ${project}.`);
  await bulkMoveJiraIssues(creds, [key], { projectKey: project, issueTypeId: typeId });
}
