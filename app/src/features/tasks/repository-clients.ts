import { CalDavClient } from '@/api/caldav/client';
import { ApiError } from '@/api/error';
import type { TaskList } from '@/api/types';
import { getAccounts } from '@/lib/credentials';
import { originOf } from '@/lib/secure-url';

export function serverRejectedWrite(error: unknown) {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408;
}

async function allClients(): Promise<CalDavClient[]> {
  const accounts = await getAccounts();
  if (accounts.length === 0) {
    throw new ApiError(503, 'No CalDAV accounts are configured on this device.');
  }
  return accounts.map((account) => new CalDavClient(account));
}

/** Locate the account+calendar that owns a namespaced list id and return its client. */
export async function resolveListTarget(listId: string): Promise<{ client: CalDavClient; target: TaskList }> {
  const accountId = listId.split(':')[0];
  const accounts = await getAccounts();
  const account = accounts.find((candidate) => candidate.id === accountId);
  if (!account) {
    throw new ApiError(404, 'Account for this task list was not found');
  }
  const client = new CalDavClient(account);
  const target = (await client.listTaskCalendars()).find((list) => list.id === listId);
  if (!target) {
    throw new ApiError(404, 'Task list not found');
  }
  return { client, target };
}

/** Resolve an exact account first; origin-only routing is safe only when unambiguous. */
export async function clientForTask(taskId: string, accountId?: string): Promise<CalDavClient> {
  const clients = await allClients();
  if (accountId) {
    const exact = clients.find((candidate) => candidate.account.id === accountId);
    if (exact) return exact;
    throw new ApiError(404, 'The account that owns this task is no longer configured.');
  }
  const origin = originOf(taskId);
  const matches = clients.filter((candidate) => candidate.origin === origin);
  if (matches.length !== 1) {
    throw new ApiError(
      matches.length > 1 ? 409 : 404,
      matches.length > 1
        ? 'More than one account uses this server. Refresh the task before changing it.'
        : 'No configured account matches this task’s server. Re-add the account or refresh your lists.'
    );
  }
  return matches[0];
}

export function isNextcloud(client: CalDavClient) {
  return client.account.serverType === 'nextcloud';
}
