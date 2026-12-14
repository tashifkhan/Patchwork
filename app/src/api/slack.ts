import type { SlackCredentials } from '@/lib/credentials-types';

/**
 * Slack Web API client for importing Slack to-dos into Patchwork. It reads
 * Slack Lists (`slackLists.items.list`) and, where Slack still serves them,
 * reminders (`reminders.list`). It only reads; nothing is written to Slack.
 *
 * Auth is a user token (xoxp-) from an app the person creates in their own
 * workspace, sent as a Bearer header. Slack has no endpoint that lists a
 * person's Lists, so each one is added by pasting its link.
 *
 * Endpoints used:
 *   POST auth.test
 *   POST slackLists.items.list   (lists:read)
 *   POST reminders.list          (reminders:read; Slack has been retiring it since 2023)
 */

const API = 'https://slack.com/api/';
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_ITEM_PAGES = 10;

/** User scopes the Patchwork app needs. */
export const SLACK_USER_SCOPES = ['lists:read', 'reminders:read'] as const;

/**
 * Opens Slack's "Create an app" flow with Patchwork's manifest filled in, so
 * setup is: pick a workspace, create, install, copy the user token.
 */
export const SLACK_NEW_APP_URL = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(
  JSON.stringify({
    display_information: {
      name: 'Patchwork',
      description: 'Imports your Slack Lists and reminders into Patchwork tasks.',
    },
    oauth_config: { scopes: { user: SLACK_USER_SCOPES } },
  }),
)}`;

export class SlackError extends Error {
  constructor(
    message: string,
    /** Slack's error code, e.g. `invalid_auth`, or an HTTP status for transport errors. */
    readonly code?: string,
    /** True when the token no longer works and the user must paste a new one. */
    readonly requiresReconnect = false,
  ) {
    super(message);
    this.name = 'SlackError';
  }
}

const RECONNECT_CODES = new Set([
  'invalid_auth',
  'not_authed',
  'token_revoked',
  'token_expired',
  'account_inactive',
]);

function messageFor(code: string): string {
  switch (code) {
    case 'invalid_auth':
    case 'not_authed':
      return 'Slack did not accept this token. Copy the User OAuth Token (it starts with xoxp-).';
    case 'token_revoked':
    case 'token_expired':
    case 'account_inactive':
      return 'This Slack token no longer works. Paste a new one.';
    case 'missing_scope':
      return 'The Slack app is missing a permission. Add the lists:read user scope, reinstall the app and paste the new token.';
    case 'not_allowed_token_type':
      return 'Use the User OAuth Token (xoxp-), not the bot token.';
    case 'list_not_found':
      return 'Slack could not find that list. Check the link, and that you can open the list in Slack.';
    case 'ratelimited':
      return 'Slack is rate limiting requests. Try again in a minute.';
    case 'feature_not_enabled':
    case 'paid_only':
      return 'Slack Lists need a paid Slack plan.';
    default:
      return `Slack returned an error (${code}).`;
  }
}

type SlackResponse = { ok: boolean; error?: string; response_metadata?: { next_cursor?: string } } & Record<string, unknown>;

/** Form-encode by hand: React Native's URLSearchParams has no `toString` on some versions. */
function formBody(params: Record<string, string | number | boolean | undefined>) {
  return Object.entries(params)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
}

export async function slackCall(
  token: string,
  method: string,
  params: Record<string, string | number | boolean | undefined> = {},
): Promise<SlackResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${API}${method}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token.trim()}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody(params),
      signal: controller.signal,
    });
  } catch {
    throw new SlackError(
      controller.signal.aborted ? 'Slack took too long to answer.' : 'Could not reach Slack. Check your connection.',
      'network',
    );
  } finally {
    clearTimeout(timer);
  }
  if (response.status === 429) throw new SlackError(messageFor('ratelimited'), 'ratelimited');
  let body: SlackResponse;
  try {
    body = (await response.json()) as SlackResponse;
  } catch {
    throw new SlackError(`Slack returned HTTP ${response.status}.`, String(response.status));
  }
  if (!body.ok) {
    const code = body.error ?? 'unknown_error';
    throw new SlackError(messageFor(code), code, RECONNECT_CODES.has(code));
  }
  return body;
}

/** Check a token and read the workspace and user it belongs to. */
export async function connectSlack(token: string): Promise<SlackCredentials> {
  const trimmed = token.trim();
  if (!trimmed) throw new SlackError('Paste your Slack user token.', 'empty');
  if (trimmed.startsWith('xoxb-')) throw new SlackError(messageFor('not_allowed_token_type'), 'not_allowed_token_type');
  const body = await slackCall(trimmed, 'auth.test');
  const teamUrl = typeof body.url === 'string' ? body.url : '';
  return {
    schemaVersion: 1,
    token: trimmed,
    teamId: String(body.team_id ?? ''),
    teamName: String(body.team ?? 'Slack'),
    teamUrl: teamUrl.endsWith('/') ? teamUrl : `${teamUrl}/`,
    userId: String(body.user_id ?? ''),
    userName: String(body.user ?? ''),
    validatedAt: new Date().toISOString(),
  };
}

// ── Lists ──────────────────────────────────────────────────────────────

/** A Slack List the user follows for import. */
export interface SlackListRef {
  /** The list's file id, e.g. F07ABC123. */
  id: string;
  name: string;
  /** The link the user pasted, used to open the list from an imported task. */
  url: string | null;
}

/**
 * Pull a list id out of a pasted Slack link or a bare id. List ids are file
 * ids (F + uppercase letters and digits). Links look like
 * `https://acme.slack.com/lists/T0123/F0456?record_id=Rec…`.
 */
export function parseSlackListRef(input: string): { id: string; url: string | null } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^F[A-Z0-9]{6,}$/.test(trimmed)) return { id: trimmed, url: null };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (!/(^|\.)slack\.com$/i.test(url.hostname)) return null;
  const segments = url.pathname.split('/').filter(Boolean);
  const id = segments.reverse().find((segment) => /^F[A-Z0-9]{6,}$/.test(segment));
  if (!id) return null;
  return { id, url: `${url.origin}${url.pathname}` };
}

/** Something in Slack that can become a Patchwork task. */
export interface SlackImportItem {
  /** Stable across fetches; used to remember what was already imported. */
  key: string;
  source: 'list' | 'reminder';
  /** List name, or "Reminders". */
  sourceName: string;
  title: string;
  done: boolean;
  /** `YYYY-MM-DD` for list dates, a full ISO time for reminders, or null. */
  dueAt: string | null;
  /** Where to open it in Slack. */
  url: string | null;
  /** Key of the parent item, for Slack List subtasks. */
  parentKey: string | null;
}

interface SlackColumn {
  id: string;
  key?: string;
  name?: string;
  type?: string;
  is_primary_column?: boolean;
}

interface SlackField {
  key?: string;
  column_id?: string;
  value?: unknown;
  text?: unknown;
  checkbox?: unknown;
  select?: unknown;
  date?: unknown;
}

interface SlackItem {
  id: string;
  list_id?: string;
  parent_record_id?: string;
  fields?: SlackField[];
}

const DONE_STATUSES = new Set(['completed', 'complete', 'done', 'closed', 'resolved']);

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function plainText(field: SlackField): string {
  const text = first(field.text);
  if (typeof text === 'string') return text;
  return typeof field.value === 'string' && !field.value.trim().startsWith('[') ? field.value : '';
}

function truthy(value: unknown): boolean {
  const v = first(value);
  return v === true || v === 'true' || v === 1;
}

function dateOf(field: SlackField): string | null {
  const candidate = first(field.date) ?? field.value;
  return typeof candidate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(candidate) ? candidate : null;
}

/** Strip Slack mrkdwn emphasis so a title reads as plain text. */
function cleanTitle(text: string): string {
  return text
    .replace(/<([^|>]+)\|([^>]+)>/g, '$2')
    .replace(/<([^>]+)>/g, '$1')
    .replace(/(^|\s)[*_~]+(\S[^*_~]*?)[*_~]+(?=\s|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function listFromResponse(body: Record<string, unknown>): { title: string | null; schema: SlackColumn[] } {
  const list = (body.list ?? {}) as Record<string, unknown>;
  const metadata = (list.list_metadata ?? body.list_metadata ?? {}) as Record<string, unknown>;
  const schema = (Array.isArray(metadata.schema) ? metadata.schema : Array.isArray(list.schema) ? list.schema : []) as SlackColumn[];
  const title = [list.title, list.name].find((value): value is string => typeof value === 'string' && value.trim() !== '');
  return { title: title ?? null, schema };
}

/** Turn Slack List rows into import items. Exported for tests. */
export function mapSlackListItems(
  list: SlackListRef,
  items: SlackItem[],
  schema: SlackColumn[],
): SlackImportItem[] {
  const byId = new Map(schema.map((column) => [column.id, column]));
  const columnOf = (field: SlackField) => (field.column_id ? byId.get(field.column_id) : undefined);
  const typeOf = (field: SlackField) => columnOf(field)?.type ?? '';
  const primaryId = schema.find((column) => column.is_primary_column)?.id;

  return items.map((item) => {
    const fields = item.fields ?? [];
    const titleField =
      (primaryId ? fields.find((field) => field.column_id === primaryId) : undefined) ??
      fields.find((field) => typeOf(field) === 'text' || typeOf(field) === 'rich_text') ??
      fields.find((field) => plainText(field) !== '');
    const title = titleField ? cleanTitle(plainText(titleField)) : '';

    const completedField =
      fields.find((field) => typeOf(field) === 'todo_completed') ??
      fields.find((field) => typeOf(field) === 'checkbox' || field.checkbox !== undefined);
    const statusField = fields.find(
      (field) => field.select !== undefined && (typeOf(field) === 'select' || /status/i.test(field.key ?? columnOf(field)?.name ?? '')),
    );
    const done = completedField
      ? truthy(completedField.checkbox ?? completedField.value)
      : statusField
        ? DONE_STATUSES.has(String(first(statusField.select) ?? '').toLowerCase())
        : false;

    const dueField =
      fields.find((field) => typeOf(field) === 'todo_due_date') ??
      fields.find((field) => typeOf(field) === 'date' || field.date !== undefined);

    return {
      key: `list:${list.id}:${item.id}`,
      source: 'list' as const,
      sourceName: list.name,
      title: title || 'Untitled Slack item',
      done,
      dueAt: dueField ? dateOf(dueField) : null,
      url: list.url ? `${list.url}?record_id=${encodeURIComponent(item.id)}` : null,
      parentKey: item.parent_record_id ? `list:${list.id}:${item.parent_record_id}` : null,
    };
  });
}

/** Read a list's name. Used to check a pasted link before it is saved. */
export async function fetchSlackListInfo(token: string, ref: { id: string; url: string | null }): Promise<SlackListRef> {
  const body = await slackCall(token, 'slackLists.items.list', { list_id: ref.id, include_list: true, limit: 1 });
  return { id: ref.id, url: ref.url, name: listFromResponse(body).title ?? 'Slack list' };
}

export async function fetchSlackListItems(token: string, list: SlackListRef): Promise<SlackImportItem[]> {
  const items: SlackItem[] = [];
  let schema: SlackColumn[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_ITEM_PAGES; page += 1) {
    const body = await slackCall(token, 'slackLists.items.list', {
      list_id: list.id,
      include_list: page === 0 ? true : undefined,
      cursor,
    });
    if (page === 0) schema = listFromResponse(body).schema;
    if (Array.isArray(body.items)) items.push(...(body.items as SlackItem[]));
    cursor = body.response_metadata?.next_cursor || undefined;
    if (!cursor) break;
  }
  return mapSlackListItems(list, items, schema);
}

// ── Reminders ──────────────────────────────────────────────────────────

interface SlackReminder {
  id: string;
  text?: string;
  recurring?: boolean;
  time?: number;
  complete_ts?: number;
}

/** Exported for tests. */
export function mapSlackReminders(reminders: SlackReminder[]): SlackImportItem[] {
  return reminders
    .filter((reminder) => typeof reminder.text === 'string' && reminder.text.trim() !== '')
    .map((reminder) => ({
      key: `reminder:${reminder.id}`,
      source: 'reminder' as const,
      sourceName: 'Reminders',
      title: cleanTitle(reminder.text!),
      done: !!reminder.complete_ts,
      dueAt: !reminder.recurring && reminder.time ? new Date(reminder.time * 1000).toISOString() : null,
      url: null,
      parentKey: null,
    }));
}

/**
 * Reminders, or null when Slack no longer serves them for this token (the
 * method is being retired, or the app lacks reminders:read).
 */
export async function fetchSlackReminders(token: string): Promise<SlackImportItem[] | null> {
  try {
    const body = await slackCall(token, 'reminders.list');
    return mapSlackReminders(Array.isArray(body.reminders) ? (body.reminders as SlackReminder[]) : []);
  } catch (error) {
    if (error instanceof SlackError && !error.requiresReconnect && error.code !== 'network') return null;
    throw error;
  }
}

/** Order items so each parent comes before its subtasks. */
export function parentsFirst(items: SlackImportItem[]): SlackImportItem[] {
  const keys = new Set(items.map((item) => item.key));
  const roots = items.filter((item) => !item.parentKey || !keys.has(item.parentKey));
  const children = items.filter((item) => item.parentKey && keys.has(item.parentKey));
  return [...roots, ...children];
}
