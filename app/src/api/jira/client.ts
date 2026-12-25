import { base64Encode } from '@/lib/base64';
import { jiraAccountKey } from '@/lib/account-keys';
import type { JiraAccount, JiraCredentials } from '@/lib/credentials-types';

/**
 * Jira Cloud REST client. Talks to the site directly with Basic auth
 * (email:API token). Jira blocks browser CORS, so this only runs on iOS and
 * Android; on web there are never saved credentials.
 *
 * Endpoints used:
 *   GET  /rest/api/3/myself
 *   GET  /rest/agile/1.0/board
 *   GET  /rest/agile/1.0/board/{id}/configuration
 *   GET  /rest/agile/1.0/board/{id}/sprint?state=active
 *   GET  /rest/agile/1.0/board/{id}/issue  (or …/sprint/{sid}/issue)
 *   GET  /rest/api/3/issue/{key}/transitions, POST to apply one
 *   GET  /rest/api/3/issue/createmeta/{project}/issuetypes, POST /rest/api/3/issue
 *   GET  /rest/agile/1.0/issue/{key}?fields=sprint,closedSprints,project
 *   POST /rest/agile/1.0/sprint/{id}/issue, POST /rest/agile/1.0/backlog/issue
 */

export const JIRA_NEW_TOKEN_URL = 'https://id.atlassian.com/manage-profile/security/api-tokens';

export const REQUEST_TIMEOUT_MS = 20_000;

export class JiraError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** True when the token is rejected and the user must reconnect. */
    readonly requiresReconnect = false
  ) {
    super(message);
    this.name = 'JiraError';
  }
}

/** Normalize what people type ("acme", "acme.atlassian.net/jira/…") into a site root. */
export function normalizeJiraSite(input: string): string {
  let value = input.trim();
  if (!value) throw new JiraError('Enter your Jira site.');
  if (!/^https?:\/\//i.test(value)) {
    value = value.includes('.') ? `https://${value}` : `https://${value}.atlassian.net`;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new JiraError('That does not look like a Jira site address.');
  }
  // Dev builds only: a mock Jira on this machine (see .scratch/mock-jira.mjs).
  if (__DEV__ && url.protocol === 'http:' && ['10.0.2.2', 'localhost', '127.0.0.1'].includes(url.hostname)) {
    return `http://${url.host}`;
  }
  if (url.protocol !== 'https:') throw new JiraError('Jira sites must use https.');
  return `https://${url.host}`;
}

export class JiraClient {
  constructor(private creds: Pick<JiraCredentials, 'site' | 'email' | 'apiToken'>) {}

  get site() {
    return this.creds.site;
  }

  get authHeader() {
    return `Basic ${base64Encode(`${this.creds.email}:${this.creds.apiToken}`)}`;
  }

  async request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${this.creds.site}${path}`, {
        method,
        headers: {
          Authorization: this.authHeader,
          Accept: 'application/json',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          // Stops Jira from treating a mobile request as a browser XSRF risk.
          'X-Atlassian-Token': 'no-check',
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      if (response.status === 204) return undefined as T;
      const text = await response.text();
      let data: unknown;
      try {
        data = text ? JSON.parse(text) : undefined;
      } catch {
        data = undefined;
      }
      if (!response.ok) throw errorFromResponse(response.status, data);
      return data as T;
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error instanceof JiraError) throw error;
      if (controller.signal.aborted) throw new JiraError('Jira took too long to respond.');
      throw new JiraError(
        error instanceof Error && error.message
          ? `Could not reach Jira: ${error.message}`
          : 'Could not reach Jira.'
      );
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
    }
  }
}

export function errorFromResponse(status: number, data: unknown): JiraError {
  const record = (data ?? {}) as { errorMessages?: string[]; errors?: Record<string, string>; message?: string };
  const detail =
    record.errorMessages?.find(Boolean) ??
    Object.values(record.errors ?? {}).find(Boolean) ??
    record.message;
  if (status === 401) {
    return new JiraError(
      'Jira did not accept that email and token. Check both, and that the token has not expired.',
      status,
      true
    );
  }
  if (status === 403) return new JiraError(detail ?? 'Your Jira account cannot do that.', status);
  if (status === 404) return new JiraError(detail ?? 'Jira could not find that.', status);
  return new JiraError(detail ?? `Jira returned ${status}.`, status);
}

export function avatar(urls: unknown): string | undefined {
  if (!urls || typeof urls !== 'object') return undefined;
  const map = urls as Record<string, string>;
  return map['48x48'] ?? map['32x32'] ?? Object.values(map)[0];
}

// ── Account ────────────────────────────────────────────────────────────

/** Check site + email + token against Jira and build credentials from them. */
export async function validateJiraCredentials(input: {
  site: string;
  email: string;
  apiToken: string;
}): Promise<JiraCredentials> {
  const site = normalizeJiraSite(input.site);
  const email = input.email.trim();
  const apiToken = input.apiToken.trim();
  if (!email) throw new JiraError('Enter the email you sign in to Atlassian with.');
  if (!apiToken) throw new JiraError('Paste an API token first.');
  const client = new JiraClient({ site, email, apiToken });
  const me = await client.request<{
    accountId?: string;
    displayName?: string;
    emailAddress?: string;
    avatarUrls?: unknown;
  }>('GET', '/rest/api/3/myself');
  if (!me?.accountId) throw new JiraError('Jira returned an invalid account response.');
  const account: JiraAccount = {
    accountId: me.accountId,
    displayName: me.displayName ?? email,
    emailAddress: me.emailAddress,
    avatarUrl: avatar(me.avatarUrls),
  };
  return {
    schemaVersion: 1,
    id: jiraAccountKey({ site, account }),
    site,
    email,
    apiToken,
    account,
    validatedAt: new Date().toISOString(),
  };
}

/** Headers for loading Jira-hosted images (project avatars need auth). */
export function jiraImageHeaders(creds: JiraCredentials): Record<string, string> {
  return { Authorization: new JiraClient(creds).authHeader };
}

export function jiraIssueUrl(creds: Pick<JiraCredentials, 'site'>, key: string) {
  return `${creds.site}/browse/${encodeURIComponent(key)}`;
}
