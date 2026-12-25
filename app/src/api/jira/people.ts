import type { JiraCredentials } from '@/lib/credentials-types';
import { JiraClient, avatar } from '@/api/jira/client';

export interface ApiUser {
  accountId?: string;
  displayName?: string;
  avatarUrls?: unknown;
}

export function toUser(raw: ApiUser | null | undefined) {
  return raw?.accountId
    ? { accountId: raw.accountId, displayName: raw.displayName ?? 'Someone', avatarUrl: avatar(raw.avatarUrls) }
    : undefined;
}

// ── People and components ─────────────────────────────────────────────

export interface JiraUser {
  accountId: string;
  displayName: string;
  avatarUrl?: string;
  email?: string;
}

interface ApiSearchUser extends ApiUser {
  accountType?: string;
  active?: boolean;
  emailAddress?: string;
}

function toUsers(raw: ApiSearchUser[] | undefined): JiraUser[] {
  return (raw ?? [])
    // Apps and bots ("app", "customer") can't be assignees or reporters.
    .filter((user) => user.accountId && user.active !== false && (user.accountType ?? 'atlassian') === 'atlassian')
    .map((user) => ({
      accountId: user.accountId!,
      displayName: user.displayName ?? 'Someone',
      avatarUrl: avatar(user.avatarUrls),
      email: user.emailAddress || undefined,
    }));
}

/**
 * People who can be assigned: to an existing issue (`issueKey`), or to new
 * issues in a project (`projectKey`). An empty query lists the first few.
 */
export async function searchJiraAssignableUsers(
  creds: JiraCredentials,
  scope: { issueKey?: string; projectKey?: string },
  query: string,
  signal?: AbortSignal
): Promise<JiraUser[]> {
  const params = new URLSearchParams({ query: query.trim(), maxResults: '30' });
  if (scope.issueKey) params.set('issueKey', scope.issueKey);
  else if (scope.projectKey) params.set('project', scope.projectKey);
  const data = await new JiraClient(creds).request<ApiSearchUser[]>(
    'GET',
    `/rest/api/3/user/assignable/search?${params.toString()}`,
    undefined,
    signal
  );
  return toUsers(data);
}

/** Anyone on the site, by name or email, for the reporter. */
export async function searchJiraUsers(creds: JiraCredentials, query: string, signal?: AbortSignal): Promise<JiraUser[]> {
  const params = new URLSearchParams({ query: query.trim(), maxResults: '30' });
  const data = await new JiraClient(creds).request<ApiSearchUser[]>(
    'GET',
    `/rest/api/3/user/search?${params.toString()}`,
    undefined,
    signal
  );
  return toUsers(data);
}

export interface JiraComponent {
  id: string;
  name: string;
  description?: string;
}

/** A project's components, by name. */
export async function fetchJiraComponents(creds: JiraCredentials, projectKey: string): Promise<JiraComponent[]> {
  const data = await new JiraClient(creds).request<{ id?: string; name?: string; description?: string }[]>(
    'GET',
    `/rest/api/3/project/${encodeURIComponent(projectKey)}/components`
  );
  return (Array.isArray(data) ? data : [])
    .filter((component) => component.id && component.name)
    .map((component) => ({ id: component.id!, name: component.name!, description: component.description || undefined }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
