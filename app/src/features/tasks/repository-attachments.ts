import { CalDavClient } from '@/api/caldav/client';
import { parseVtodo, updateVtodo } from '@/api/caldav/vtodo';
import { NextcloudFiles, attachmentFolder, attachmentName, safeFileName } from '@/api/nextcloud-files';
import { randomUuid } from '@/lib/uuid';
import { ApiError } from '@/api/error';
import type { AttachmentAccess, AttachmentTarget, AttachmentUpload, Task, TaskAttachment } from '@/api/types';
import { isNetworkError, knownOffline } from '@/features/sync/connectivity';
import { getAccounts } from '@/lib/credentials';
import { addAttachment, removeAttachment } from '@/api/caldav/ics-attachments';
import { attachmentFileUri } from '@/lib/attachment-urls';
import { isLocalTaskId } from '@/features/tasks/local-tasks';
import {
  enqueue,
  getEntries,
  isPendingTaskId,
  pendingEntryId,
  pendingTask,
  withOutboxEntry,
  type OutboxAttachmentEntry,
} from '@/features/sync/outbox';
import { clientForTask, isNextcloud } from '@/features/tasks/repository-clients';

/** App documents subfolder holding files picked offline until they upload. */

const OUTBOX_FILES = 'outbox-attachments';

/** App cache subfolder for attachments downloaded to open in another app. */
const OPENED_FILES = 'attachments';

/** Image-loading details for a Nextcloud account, or null when attachments are unsupported. */
export async function getAttachmentAccess(accountId: string | undefined): Promise<AttachmentAccess | null> {
  if (!accountId) return null;
  const account = (await getAccounts()).find((candidate) => candidate.id === accountId);
  if (!account || account.serverType !== 'nextcloud') return null;
  return new NextcloudFiles(new CalDavClient(account)).attachmentAccess();
}

async function attachmentClient(taskId: string, accountId?: string) {
  if (isPendingTaskId(taskId) || isLocalTaskId(taskId)) {
    throw new ApiError(400, 'Files can only be attached to to-dos synced with Nextcloud.');
  }
  const client = await clientForTask(taskId, accountId);
  if (!isNextcloud(client)) {
    throw new ApiError(400, 'Files can only be attached to to-dos on a Nextcloud account.');
  }
  return client;
}

/**
 * Upload a file to the account's Nextcloud Files and link it from the task.
 * Offline, or for a to-do still waiting in the outbox, the file is copied into
 * the app's documents folder and queued; it resolves to null in that case.
 */
export async function addTaskAttachment(
  taskId: string,
  target: AttachmentTarget,
  file: AttachmentUpload,
  etag?: string | null
): Promise<Task | null> {
  if (isLocalTaskId(taskId)) {
    throw new ApiError(400, 'Files can only be attached to to-dos synced with Nextcloud.');
  }
  const account = (await getAccounts()).find((candidate) => candidate.id === target.account_id);
  if (!account) throw new ApiError(404, 'The account that owns this task is no longer configured.');
  if (account.serverType !== 'nextcloud') {
    throw new ApiError(400, 'Files can only be attached to to-dos on a Nextcloud account.');
  }
  const uploadId = randomUuid();
  const queue = async () => {
    const kept = await keepForOutbox(file, uploadId);
    try {
      await enqueue({
        kind: 'attachment',
        uploadId,
        taskId,
        taskUid: target.uid,
        taskTitle: target.title,
        accountId: account.id,
        accountName: target.account_name,
        file: kept,
      });
    } catch (error) {
      await dropOutboxFile(kept.uri);
      throw error;
    }
    return null;
  };
  if (isPendingTaskId(taskId) || knownOffline()) return queue();
  try {
    return await uploadAndLink(new CalDavClient(account), taskId, target.uid, file, uploadId, etag);
  } catch (error) {
    if (isNetworkError(error)) return queue();
    throw error;
  }
}

/** Sends one queued file, keeping its local copy until the server has linked it. */
export async function sendQueuedAttachment(entry: OutboxAttachmentEntry) {
  if (isPendingTaskId(entry.taskId) && (await getEntries()).some((item) => item.id === pendingEntryId(entry.taskId))) {
    throw new ApiError(409, 'Waiting for its to-do to sync first.');
  }
  const account = (await getAccounts()).find((candidate) => candidate.id === entry.accountId);
  if (!account || account.serverType !== 'nextcloud') {
    throw new ApiError(404, 'The Nextcloud account for this file is no longer connected.');
  }
  const client = new CalDavClient(account);
  const uploadId = entry.uploadId ?? entry.operationId ?? entry.id;
  try {
    await uploadAndLink(client, await locateTask(client, entry), entry.taskUid, entry.file, uploadId);
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 412)) throw error;
    await uploadAndLink(client, await locateTask(client, entry), entry.taskUid, entry.file, uploadId);
  }
}

/**
 * Remove something from the outbox along with what hangs off it: a queued
 * file's local copy, or a pending to-do's queued files.
 */
export async function discardQueued(entryId: string) {
  const discarded = await withOutboxEntry(entryId, async (entry, locked) => {
    const children = entry.kind === 'task' ? queuedAttachments(await getEntries(), pendingTask(entry).id) : [];
    await locked.remove(children.map((child) => child.id));
    if (entry.kind === 'attachment') await dropOutboxFile(entry.file.uri);
    await Promise.all(children.map((child) => dropOutboxFile(child.file.uri)));
    return true;
  });
  if (!discarded && (await getEntries()).some((entry) => entry.id === entryId)) {
    throw new ApiError(409, 'This change is syncing. Try again when it finishes.');
  }
}

export function queuedAttachments(entries: Awaited<ReturnType<typeof getEntries>>, taskId: string) {
  return entries.filter((entry): entry is OutboxAttachmentEntry =>
    entry.kind === 'attachment' && entry.taskId === taskId,
  );
}

export async function assertNoQueuedAttachments(uid: string, accountId: string | undefined) {
  const entries = await getEntries();
  if (entries.some((entry) => entry.kind === 'attachment' && entry.taskUid === uid && entry.accountId === accountId)) {
    throw new ApiError(409, 'Sync or discard the files waiting to upload before moving this to-do to another account.');
  }
}

/**
 * Downloads an attachment with the account's login into the app cache and
 * returns the local file URI, for handing to another app.
 */
export async function downloadTaskAttachment(accountId: string, attachment: TaskAttachment): Promise<string> {
  const account = (await getAccounts()).find((candidate) => candidate.id === accountId);
  if (!account || account.serverType !== 'nextcloud') {
    throw new ApiError(400, 'This file is a link to another account.');
  }
  const client = new CalDavClient(account);
  const access = await new NextcloudFiles(client).attachmentAccess();
  const url = attachmentFileUri(access, attachment);
  if (!url) throw new ApiError(400, 'This file is a link to another account.');
  const { Directory, File, Paths } = await import('expo-file-system');
  const folder = new Directory(Paths.cache, OPENED_FILES, safeFileName(account.id), safeFileName(attachment.file_id ?? randomUuid()));
  folder.create({ idempotent: true, intermediates: true });
  const destination = new File(folder, safeFileName(attachment.name) || 'file');
  const output = await File.downloadFileAsync(url, destination, {
    headers: access.headers,
    idempotent: true,
  });
  return output.uri;
}

async function uploadAndLink(
  client: CalDavClient, taskId: string, uid: string, file: AttachmentUpload, uploadId: string, etag?: string | null,
) {
  const existing = await client.fetchTaskByHref(taskId);
  const match = etag ?? existing.etag;
  const current = parseVtodo(existing.calendarData, client.absoluteUrl(taskId), existing.etag, existing.list);
  if (!current || current.uid !== uid) throw new ApiError(404, 'The to-do for this file could not be found.');
  if (etag && existing.etag && etag !== existing.etag) {
    throw new ApiError(412, 'This task changed on the server. Refresh it before adding the file.');
  }
  const path = `/${attachmentFolder(uid)}/${safeFileName(uploadId)}/${attachmentName(file.name)}`;
  if (current.attachments?.some((attachment) => attachment.path === path)) return current;

  const attachment = await new NextcloudFiles(client).uploadAttachment(uid, file, uploadId);
  const calendarData = addAttachment(updateVtodo(existing.calendarData, {}), attachment);
  const response = await client.request('PUT', client.absoluteUrl(taskId), {
      body: calendarData,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        ...(match ? { 'If-Match': match } : {}),
      },
    });
  const updated = parseVtodo(calendarData, client.absoluteUrl(taskId), response.headers.get('etag'), existing.list);
  if (!updated) throw new ApiError(500, 'Updated task could not be parsed');
  return updated;
}

/**
 * The task's current href. It may have changed since the file was queued: the
 * to-do was still in the outbox, or it moved to another list. Moves keep the
 * file name, so look for it in each of the account's lists.
 */
async function locateTask(client: CalDavClient, entry: OutboxAttachmentEntry) {
  if (!isPendingTaskId(entry.taskId)) {
    try {
      const found = await client.fetchTaskByHref(entry.taskId);
      if (parseVtodo(found.calendarData, entry.taskId, null, found.list)?.uid === entry.taskUid) return entry.taskId;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }
  const fileName = isPendingTaskId(entry.taskId)
    ? `${entry.taskUid}.ics`
    : (new URL(entry.taskId).pathname.split('/').filter(Boolean).pop() ?? `${entry.taskUid}.ics`);
  for (const list of await client.listTaskCalendars()) {
    const href = client.absoluteUrl(`${list.href.replace(/\/+$/, '')}/${fileName}`);
    try {
      const found = await client.fetchTaskInList(href, list);
      if (parseVtodo(found.calendarData, href, null, found.list)?.uid === entry.taskUid) return href;
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }
  throw new ApiError(404, `"${entry.taskTitle}" is no longer on this account.`);
}

/** Copies a picked file somewhere it survives until the outbox sends it. */
async function keepForOutbox(file: AttachmentUpload, uploadId: string): Promise<AttachmentUpload> {
  const { Directory, File, Paths } = await import('expo-file-system');
  const folder = new Directory(Paths.document, OUTBOX_FILES);
  folder.create({ idempotent: true, intermediates: true });
  const copy = new File(folder, uploadId);
  await new File(file.uri).copy(copy);
  return { ...file, uri: copy.uri };
}

export async function dropOutboxFile(uri: string) {
  try {
    const { Directory, File, Paths } = await import('expo-file-system');
    const folder = new Directory(Paths.document, OUTBOX_FILES).uri.replace(/\/$/, '');
    if (!uri.startsWith(`${folder}/`) || !/^[0-9a-f-]{36}$/i.test(uri.slice(folder.length + 1))) return;
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Already gone.
  }
}

/**
 * Unlink an attachment while keeping its file available in Nextcloud Files.
 */
export async function removeTaskAttachment(
  taskId: string,
  attachment: TaskAttachment,
  accountId?: string,
  etag?: string | null
): Promise<Task> {
  const client = await attachmentClient(taskId, accountId);
  const existing = await client.fetchTaskByHref(taskId);
  const match = etag ?? existing.etag;
  const calendarData = removeAttachment(updateVtodo(existing.calendarData, {}), attachment.url);
  const response = await client.request('PUT', client.absoluteUrl(taskId), {
    body: calendarData,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      ...(match ? { 'If-Match': match } : {}),
    },
  });
  const updated = parseVtodo(calendarData, client.absoluteUrl(taskId), response.headers.get('etag'), existing.list);
  if (!updated) throw new ApiError(500, 'Updated task could not be parsed');
  return updated;
}

/** Attachments Patchwork uploaded into this task's own folder, which it may move or delete. */
function ownedAttachmentPath(uid: string, attachment: TaskAttachment) {
  if (!uid || safeFileName(uid) !== uid) return null;
  const folder = `/${attachmentFolder(uid)}/`;
  const path = attachment.path;
  if (!path?.startsWith(folder)) return null;
  const parts = path.slice(folder.length).split('/');
  const name = parts.at(-1);
  if (!name || name === '.' || name === '..' || name.includes('\\')) return null;
  return parts.length === 1 || (parts.length === 2 && /^[0-9a-f-]{36}$/i.test(parts[0])) ? path : null;
}

export function ownedAttachments(task: Pick<Task, 'uid' | 'attachments'>) {
  return (task.attachments ?? []).flatMap((attachment) => {
    const path = ownedAttachmentPath(task.uid, attachment);
    return path ? [{ ...attachment, path }] : [];
  });
}

/**
 * Copies a task's own images to another Nextcloud account and points its
 * ATTACH lines at the copies. Links to anything else are left as they are.
 */
export async function copyAttachments(source: CalDavClient, destination: CalDavClient, calendarData: string, task: Pick<Task, 'uid' | 'attachments'>) {
  let next = calendarData;
  const copied: TaskAttachment[] = [];
  try {
    for (const attachment of ownedAttachments(task)) {
      const blob = await new NextcloudFiles(source).downloadFile(attachment.path);
      const copy = await new NextcloudFiles(destination).uploadBlob(
        task.uid,
        blob,
        attachment.name,
        attachment.mime ?? (blob.type || 'application/octet-stream'),
        randomUuid()
      );
      copied.push(copy);
      next = addAttachment(removeAttachment(next, attachment.url), copy);
    }
  } catch (error) {
    await deleteCopiedFiles(destination, copied);
    throw error;
  }
  return { calendarData: next, copied };
}

export async function deleteCopiedFiles(client: CalDavClient, copies: TaskAttachment[]) {
  await Promise.all(copies.map(({ path }) => path && new NextcloudFiles(client).deleteFile(path).catch(() => {})));
}
