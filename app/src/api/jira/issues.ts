import { adfToMarkdown, markdownToAdf, type AdfDoc, type AdfNode } from '@/lib/adf';
import type { JiraCredentials } from '@/lib/credentials-types';
import { JiraClient, JiraError, REQUEST_TIMEOUT_MS, errorFromResponse } from '@/api/jira/client';
import { transitionJiraIssue, type JiraBoard, type JiraColumn } from '@/api/jira/boards';
import { toUser, type ApiUser, type JiraComponent } from '@/api/jira/people';

export interface JiraIssueType {
  id: string;
  name: string;
  iconUrl?: string;
}

/** Issue types you can create in a project, without sub-tasks. */
export async function fetchJiraIssueTypes(creds: JiraCredentials, projectKey: string): Promise<JiraIssueType[]> {
  const meta = await new JiraClient(creds).request<{
    issueTypes?: { id: string; name: string; subtask?: boolean; iconUrl?: string }[];
    values?: { id: string; name: string; subtask?: boolean; iconUrl?: string }[];
  }>('GET', `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`);
  return (meta?.issueTypes ?? meta?.values ?? [])
    .filter((type) => !type.subtask)
    .map(({ id, name, iconUrl }) => ({ id, name, iconUrl }));
}

/** Task when the project has it, else the first standard type that is not an Epic. */
export function defaultIssueType(types: JiraIssueType[]): JiraIssueType | undefined {
  return (
    types.find((candidate) => candidate.name.toLowerCase() === 'task') ??
    types.find((candidate) => candidate.name.toLowerCase() !== 'epic') ??
    types[0]
  );
}

export interface JiraIssueCreate {
  board: JiraBoard;
  summary: string;
  /** Markdown. */
  description?: string;
  issueTypeId?: string;
  priorityId?: string;
  labels?: string[];
  /** YYYY-MM-DD. */
  duedate?: string | null;
  /** Assign to the connected user (default true), so it shows on "assigned to me" boards. */
  assignToMe?: boolean;
  /** Someone else to assign, or null for nobody. Overrides `assignToMe` when set. */
  assigneeId?: string | null;
  /** Reporter, when it should not be the connected user. */
  reporterId?: string;
  componentIds?: string[];
  column?: JiraColumn;
  firstColumn?: JiraColumn;
  sprintId?: number;
}

/** Create an issue in a board's project, sprint and column. */
export async function createJiraIssue(creds: JiraCredentials, input: JiraIssueCreate): Promise<{ id: string; key: string }> {
  const project = input.board.projectKey;
  if (!project) throw new JiraError('This board is not tied to one project, so Patchwork cannot add to it.');
  const summary = input.summary.trim();
  if (!summary) throw new JiraError('An issue needs a summary.');
  const client = new JiraClient(creds);
  let issueTypeId = input.issueTypeId;
  if (!issueTypeId) {
    const type = defaultIssueType(await fetchJiraIssueTypes(creds, project));
    if (!type) throw new JiraError('Jira lists no issue types you can create in this project.');
    issueTypeId = type.id;
  }

  const description = input.description?.trim() ? markdownToAdf(input.description) : null;
  const labels = [...new Set((input.labels ?? []).map((label) => label.trim().replace(/\s+/g, '-')).filter(Boolean))];
  const fields: Record<string, unknown> = {
    project: { key: project },
    summary,
    issuetype: { id: issueTypeId },
    ...(description ? { description } : {}),
    ...(labels.length ? { labels } : {}),
    ...(input.priorityId ? { priority: { id: input.priorityId } } : {}),
    ...(input.duedate ? { duedate: input.duedate } : {}),
    ...(input.componentIds?.length ? { components: input.componentIds.map((id) => ({ id })) } : {}),
  };
  // Explicit choice first, then the "assign to me" switch.
  const assigneeId =
    input.assigneeId !== undefined ? input.assigneeId : input.assignToMe !== false ? creds.account.accountId : null;
  const people: Record<string, unknown> = {
    ...(assigneeId ? { assignee: { accountId: assigneeId } } : {}),
    ...(input.reporterId ? { reporter: { accountId: input.reporterId } } : {}),
  };
  let created: { id: string; key: string };
  try {
    created = await client.request('POST', '/rest/api/3/issue', { fields: { ...fields, ...people } });
  } catch (error) {
    // Some projects don't put assignee or reporter on the create screen. Create
    // without them, then set each one on its own.
    if (!(error instanceof JiraError) || error.status !== 400 || Object.keys(people).length === 0) throw error;
    created = await client.request('POST', '/rest/api/3/issue', { fields });
    if (assigneeId) await assignJiraIssue(creds, created.key, assigneeId).catch(() => {});
    if (input.reporterId) {
      await updateJiraIssue(creds, created.key, { reporterId: input.reporterId }).catch(() => {});
    }
  }
  if (input.sprintId != null) {
    await client.request('POST', `/rest/agile/1.0/sprint/${input.sprintId}/issue`, {
      issues: [created.key],
    });
  }
  // New issues start in the workflow's first status; move them if asked for another column.
  if (input.column && input.column.name !== input.firstColumn?.name) {
    await transitionJiraIssue(creds, created.key, input.column);
  }
  return created;
}

// ── One issue ──────────────────────────────────────────────────────────

/** An issue with everything the in-app editor shows. */
export interface JiraIssueDetail {
  id: string;
  key: string;
  summary: string;
  /** Description as Markdown (converted from Jira's document format), for search and previews. */
  description: string;
  /** The description as Jira stores it (ADF), or null when there is none. */
  descriptionDoc: AdfNode | null;
  /** Images and files in the description, by ADF media id. */
  media: Record<string, JiraMedia>;
  status: { id: string; name: string; category: string };
  type?: { name: string; iconUrl?: string };
  priority?: { id: string; name: string; iconUrl?: string };
  assignee?: { accountId: string; displayName: string; avatarUrl?: string };
  reporter?: { accountId: string; displayName: string; avatarUrl?: string };
  labels: string[];
  components: JiraComponent[];
  /** The project the issue lives in, for its components and people. */
  projectKey?: string;
  duedate: string | null;
  created?: string;
  updated?: string;
  /** The issue type's id, for moves that keep it. */
  typeId?: string;
  /** True when the issue is itself a sub-task. */
  isSubtask: boolean;
  /** The issue this one sits under: a sub-task's parent, or a story's epic. */
  parent?: { key: string; summary: string; typeIconUrl?: string; isSubtaskParent: boolean };
  /** The issue's sub-tasks, in Jira's order. */
  subtasks: JiraSubtask[];
  /** Fields this user may change, from Jira's edit metadata. */
  editable: {
    summary: boolean;
    description: boolean;
    duedate: boolean;
    labels: boolean;
    priority: boolean;
    components: boolean;
    reporter: boolean;
  };
}

export async function fetchJiraIssue(creds: JiraCredentials, key: string): Promise<JiraIssueDetail> {
  const client = new JiraClient(creds);
  const raw = await client.request<{
    id: string;
    key: string;
    fields?: {
      summary?: string;
      description?: unknown;
      status?: { id?: string; name?: string; statusCategory?: { key?: string } };
      issuetype?: { id?: string; name?: string; iconUrl?: string; subtask?: boolean };
      priority?: { id?: string; name?: string; iconUrl?: string } | null;
      assignee?: ApiUser | null;
      reporter?: ApiUser | null;
      parent?: ApiRelative | null;
      subtasks?: ApiRelative[];
      labels?: string[];
      components?: { id?: string; name?: string; description?: string }[];
      project?: { key?: string };
      duedate?: string | null;
      created?: string;
      updated?: string;
      attachment?: ApiAttachment[];
    };
    renderedFields?: { description?: string | null };
    editmeta?: { fields?: Record<string, unknown> };
  }>(
    'GET',
    `/rest/api/3/issue/${encodeURIComponent(key)}?fields=summary,description,status,issuetype,priority,assignee,reporter,labels,components,project,duedate,created,updated,attachment,parent,subtasks&expand=editmeta,renderedFields`
  );
  const f = raw.fields ?? {};
  const isSubtask = f.issuetype?.subtask === true;
  const { markdown } = adfToMarkdown(f.description);
  const doc = f.description && typeof f.description === 'object' ? (f.description as AdfNode) : null;
  const meta = raw.editmeta?.fields ?? {};
  return {
    id: raw.id,
    key: raw.key,
    summary: f.summary ?? raw.key,
    description: markdown,
    descriptionDoc: doc,
    media: jiraDescriptionMedia(creds, doc, f.attachment ?? [], raw.renderedFields?.description ?? ''),
    status: { id: f.status?.id ?? '', name: f.status?.name ?? '', category: f.status?.statusCategory?.key ?? 'new' },
    type: f.issuetype?.name ? { name: f.issuetype.name, iconUrl: f.issuetype.iconUrl } : undefined,
    priority: f.priority?.id
      ? { id: f.priority.id, name: f.priority.name ?? '', iconUrl: f.priority.iconUrl }
      : undefined,
    assignee: toUser(f.assignee),
    reporter: toUser(f.reporter),
    labels: f.labels ?? [],
    components: (f.components ?? [])
      .filter((component) => component.id)
      .map((component) => ({ id: component.id!, name: component.name ?? '', description: component.description })),
    projectKey: f.project?.key,
    duedate: f.duedate ?? null,
    created: f.created,
    updated: f.updated,
    typeId: f.issuetype?.id,
    isSubtask,
    parent: f.parent?.key
      ? {
          key: f.parent.key,
          summary: f.parent.fields?.summary ?? f.parent.key,
          typeIconUrl: f.parent.fields?.issuetype?.iconUrl,
          isSubtaskParent: isSubtask,
        }
      : undefined,
    subtasks: (f.subtasks ?? []).filter((sub) => sub.key).map(toSubtask),
    editable: {
      summary: 'summary' in meta,
      description: 'description' in meta,
      duedate: 'duedate' in meta,
      labels: 'labels' in meta,
      priority: 'priority' in meta,
      components: 'components' in meta,
      reporter: 'reporter' in meta,
    },
  };
}

export interface JiraIssuePatch {
  summary?: string;
  /**
   * Markdown, or a whole ADF document (descriptions with images and tables
   * keep those nodes as they were). Empty text or null clears it.
   */
  description?: string | AdfDoc | null;
  duedate?: string | null;
  labels?: string[];
  priorityId?: string;
  componentIds?: string[];
  reporterId?: string;
}

/** Save edited fields. Only the fields present in `patch` are sent. */
export async function updateJiraIssue(creds: JiraCredentials, key: string, patch: JiraIssuePatch): Promise<void> {
  const fields: Record<string, unknown> = {};
  if (patch.summary !== undefined) {
    const summary = patch.summary.trim();
    if (!summary) throw new JiraError('An issue needs a summary.');
    fields.summary = summary;
  }
  if (patch.description !== undefined) {
    fields.description = typeof patch.description === 'string' ? markdownToAdf(patch.description) : patch.description;
  }
  if (patch.duedate !== undefined) fields.duedate = patch.duedate;
  if (patch.labels !== undefined) {
    // Jira labels cannot contain spaces.
    fields.labels = [...new Set(patch.labels.map((label) => label.trim().replace(/\s+/g, '-')).filter(Boolean))];
  }
  if (patch.priorityId !== undefined) fields.priority = { id: patch.priorityId };
  if (patch.componentIds !== undefined) fields.components = patch.componentIds.map((id) => ({ id }));
  if (patch.reporterId !== undefined) fields.reporter = { accountId: patch.reporterId };
  if (Object.keys(fields).length === 0) return;
  await new JiraClient(creds).request('PUT', `/rest/api/3/issue/${encodeURIComponent(key)}`, { fields });
}

// ── Attachments ────────────────────────────────────────────────────────

interface ApiAttachment {
  id?: string | number;
  filename?: string;
  mimeType?: string;
  size?: number;
  content?: string;
  thumbnail?: string;
}

/** An image or file from a description, loadable with `jiraImageHeaders`. */
export interface JiraMedia {
  attachmentId: string;
  filename: string;
  mimeType?: string;
  size?: number;
  /** The full file, on the Jira site. */
  url: string;
  /** A small preview Jira renders, for images. */
  thumbnailUrl?: string;
  isImage: boolean;
}

const IMAGE_FILE = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|svg)$/i;

/**
 * Match the description's ADF media nodes to the issue's attachments. ADF
 * names media by a Media Services id, which the attachment list does not
 * carry. The rendered HTML does: by `data-media-services-id` when present,
 * else the `alt` filename, else the order the images appear in. Only URLs on
 * the Jira site are kept, so the auth header never goes anywhere else.
 */
export function jiraDescriptionMedia(
  creds: Pick<JiraCredentials, 'site'>,
  doc: AdfNode | null,
  attachments: ApiAttachment[],
  renderedHtml: string
): Record<string, JiraMedia> {
  const nodes: { id: string; alt?: string }[] = [];
  const walk = (node: AdfNode) => {
    if ((node.type === 'media' || node.type === 'mediaInline') && node.attrs?.type !== 'external') {
      const id = node.attrs?.id;
      if (typeof id === 'string' && id) {
        nodes.push({ id, alt: typeof node.attrs?.alt === 'string' ? node.attrs.alt : undefined });
      }
    }
    node.content?.forEach(walk);
  };
  if (doc) walk(doc);
  if (nodes.length === 0) return {};

  const onSite = (url: string | undefined) => {
    if (!url) return undefined;
    const absolute = url.startsWith('/') ? `${creds.site}${url}` : url;
    return absolute.startsWith(`${creds.site}/`) ? absolute : undefined;
  };
  const byId = new Map<string, JiraMedia>();
  for (const raw of attachments) {
    const id = raw.id != null ? String(raw.id) : '';
    const url = onSite(raw.content) ?? (id ? `${creds.site}/rest/api/3/attachment/content/${id}` : undefined);
    if (!id || !url) continue;
    const filename = raw.filename ?? 'Attachment';
    byId.set(id, {
      attachmentId: id,
      filename,
      mimeType: raw.mimeType,
      size: raw.size,
      url,
      thumbnailUrl: onSite(raw.thumbnail),
      isImage: raw.mimeType ? raw.mimeType.startsWith('image/') : IMAGE_FILE.test(filename),
    });
  }

  // Attachment ids in the rendered description, in document order.
  const rendered: { attachmentId: string; mediaId?: string }[] = [];
  for (const tag of renderedHtml.match(/<(?:img|a)\b[^>]*>/gi) ?? []) {
    const attachmentId = /\/(?:rest\/api\/\d+\/attachment\/(?:content|thumbnail)|secure\/(?:attachment|thumbnail))\/(\d+)/.exec(tag)?.[1];
    if (!attachmentId) continue;
    const mediaId = /data-media-services-id="([^"]+)"/.exec(tag)?.[1];
    if (!rendered.some((entry) => entry.attachmentId === attachmentId)) rendered.push({ attachmentId, mediaId });
  }

  const result: Record<string, JiraMedia> = {};
  const used = new Set<string>();
  const take = (mediaId: string, attachment: JiraMedia | undefined) => {
    if (!attachment || used.has(attachment.attachmentId) || result[mediaId]) return;
    result[mediaId] = attachment;
    used.add(attachment.attachmentId);
  };
  for (const entry of rendered) if (entry.mediaId) take(entry.mediaId, byId.get(entry.attachmentId));
  for (const node of nodes) {
    if (result[node.id] || !node.alt) continue;
    take(node.id, [...byId.values()].find((candidate) => candidate.filename === node.alt && !used.has(candidate.attachmentId)));
  }
  // Same number of unmatched media nodes and rendered attachments: pair them in order.
  const left = nodes.filter((node) => !result[node.id]);
  const unmatched = rendered.filter((entry) => !used.has(entry.attachmentId));
  if (left.length > 0 && left.length === unmatched.length) {
    left.forEach((node, index) => take(node.id, byId.get(unmatched[index].attachmentId)));
  }
  return result;
}

export interface JiraTransition {
  id: string;
  name: string;
  to: { id: string; name: string; category: string };
}

/** The statuses an issue can move to from where it is now. */
export async function fetchJiraTransitions(creds: JiraCredentials, key: string): Promise<JiraTransition[]> {
  const data = await new JiraClient(creds).request<{
    transitions?: { id: string; name: string; to?: { id?: string; name?: string; statusCategory?: { key?: string } } }[];
  }>('GET', `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`);
  return (data?.transitions ?? []).map((transition) => ({
    id: transition.id,
    name: transition.name,
    to: {
      id: transition.to?.id ?? '',
      name: transition.to?.name ?? transition.name,
      category: transition.to?.statusCategory?.key ?? 'new',
    },
  }));
}

/** Delete an issue. Jira refuses when it has subtasks, and says so. */
/** Attach a local file (a photo from the assistant) to an issue. */
export async function uploadJiraAttachment(
  creds: JiraCredentials,
  key: string,
  file: { uri: string; mimeType: string; name: string }
): Promise<void> {
  const client = new JiraClient(creds);
  const form = new FormData();
  // React Native's FormData takes a file as { uri, name, type }.
  form.append('file', { uri: file.uri, name: file.name, type: file.mimeType } as unknown as Blob);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS * 3);
  try {
    const response = await fetch(`${creds.site}/rest/api/3/issue/${encodeURIComponent(key)}/attachments`, {
      method: 'POST',
      headers: { Authorization: client.authHeader, Accept: 'application/json', 'X-Atlassian-Token': 'no-check' },
      body: form,
      signal: controller.signal,
    });
    if (!response.ok) {
      const text = await response.text();
      let data: unknown;
      try {
        data = text ? JSON.parse(text) : undefined;
      } catch {
        data = undefined;
      }
      throw errorFromResponse(response.status, data);
    }
  } catch (error) {
    if (error instanceof JiraError) throw error;
    if (controller.signal.aborted) throw new JiraError('Jira took too long to take the image.');
    throw new JiraError(error instanceof Error && error.message ? error.message : 'Could not upload the image.');
  } finally {
    clearTimeout(timeout);
  }
}

export async function deleteJiraIssue(creds: JiraCredentials, key: string): Promise<void> {
  await new JiraClient(creds).request('DELETE', `/rest/api/3/issue/${encodeURIComponent(key)}`);
}

export async function applyJiraTransition(creds: JiraCredentials, key: string, transitionId: string): Promise<void> {
  await new JiraClient(creds).request('POST', `/rest/api/3/issue/${encodeURIComponent(key)}/transitions`, {
    transition: { id: transitionId },
  });
}

export async function fetchJiraPriorities(
  creds: JiraCredentials
): Promise<{ id: string; name: string; iconUrl?: string }[]> {
  const data = await new JiraClient(creds).request<{ id: string; name: string; iconUrl?: string }[]>(
    'GET',
    '/rest/api/3/priority'
  );
  return Array.isArray(data) ? data.map(({ id, name, iconUrl }) => ({ id, name, iconUrl })) : [];
}

/** Assign an issue to anyone (by account id), or unassign it (null). */
export async function assignJiraIssue(creds: JiraCredentials, key: string, accountId: string | null): Promise<void> {
  await new JiraClient(creds).request('PUT', `/rest/api/3/issue/${encodeURIComponent(key)}/assignee`, {
    accountId,
  });
}

// ── Sub-tasks and parents ─────────────────────────────────────────────

export interface JiraSubtask {
  id?: string;
  key: string;
  summary: string;
  statusName: string;
  /** new / indeterminate / done */
  category: string;
  typeIconUrl?: string;
}

interface ApiRelative {
  id?: string;
  key?: string;
  fields?: {
    summary?: string;
    status?: { name?: string; statusCategory?: { key?: string } };
    issuetype?: { iconUrl?: string; subtask?: boolean };
  };
}

function toSubtask(raw: ApiRelative): JiraSubtask {
  return {
    id: raw.id,
    key: raw.key ?? '',
    summary: raw.fields?.summary ?? raw.key ?? '',
    statusName: raw.fields?.status?.name ?? '',
    category: raw.fields?.status?.statusCategory?.key ?? 'new',
    typeIconUrl: raw.fields?.issuetype?.iconUrl,
  };
}
