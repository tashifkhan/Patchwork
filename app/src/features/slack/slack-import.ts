import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  connectSlack,
  fetchSlackListItems,
  fetchSlackReminders,
  parentsFirst,
  SlackError,
  type SlackImportItem,
} from '@/api/slack';
import type { TaskCreate } from '@/api/types';
import { createTask, createTaskList } from '@/features/tasks/repository';
import { clearSlackCredentials, getSlackCredentials, saveSlackCredentials } from '@/lib/credentials';
import { queryKeys } from '@/lib/query-client';
import { randomUuid } from '@/lib/uuid';
import { useSettingsStore } from '@/stores/settings-store';

/** Name of the Patchwork list Slack imports land in. */
export const SLACK_TASK_LIST_NAME = 'Slack';

const credentialsKey = ['slack', 'credentials'] as const;

export function useSlackCredentials() {
  return useQuery({
    queryKey: credentialsKey,
    queryFn: () => getSlackCredentials(),
    enabled: process.env.EXPO_OS !== 'web',
    staleTime: Infinity,
  });
}

export function useConnectSlack() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (token: string) => {
      const creds = await connectSlack(token);
      await saveSlackCredentials(creds);
      return creds;
    },
    onSuccess: (creds) => {
      client.setQueryData(credentialsKey, creds);
      void client.invalidateQueries({ queryKey: ['slack', 'items'] });
    },
  });
}

export function useDisconnectSlack() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => clearSlackCredentials(),
    onSuccess: () => {
      client.setQueryData(credentialsKey, null);
      client.removeQueries({ queryKey: ['slack', 'items'] });
    },
  });
}

export interface SlackItemsResult {
  items: SlackImportItem[];
  /** One message per list that failed to load. */
  warnings: string[];
  /** False when Slack no longer serves reminders for this token. */
  remindersAvailable: boolean;
  /** The token was rejected; the user needs to paste a new one. */
  needsReconnect: boolean;
}

/** Everything importable from the followed Slack Lists and reminders. */
export function useSlackItems(enabled: boolean) {
  const lists = useSettingsStore((state) => state.slackLists);
  return useQuery({
    queryKey: ['slack', 'items', lists.map((list) => list.id).join(',')],
    enabled,
    queryFn: async (): Promise<SlackItemsResult> => {
      const creds = await getSlackCredentials();
      if (!creds) return { items: [], warnings: [], remindersAvailable: false, needsReconnect: true };
      const [listResults, reminders] = await Promise.all([
        Promise.allSettled(lists.map((list) => fetchSlackListItems(creds.token, list))),
        fetchSlackReminders(creds.token).catch((error: unknown) => error),
      ]);
      const errors = [
        ...listResults.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : [])),
        ...(reminders instanceof Error ? [reminders] : []),
      ];
      const needsReconnect = errors.some((error) => error instanceof SlackError && error.requiresReconnect);
      const warnings = listResults.flatMap((result, index) =>
        result.status === 'rejected'
          ? [`${lists[index].name}: ${result.reason instanceof Error ? result.reason.message : 'could not be loaded.'}`]
          : [],
      );
      const items = listResults.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
      if (Array.isArray(reminders)) items.push(...reminders);
      if (items.length === 0 && errors.length > 0 && lists.length > 0 && warnings.length === lists.length) {
        throw errors[0] instanceof Error ? errors[0] : new SlackError('Slack could not be loaded.');
      }
      return { items, warnings, remindersAvailable: Array.isArray(reminders), needsReconnect };
    },
  });
}

/** Notes for an imported task: where it came from, with a link back when there is one. */
export function slackTaskNotes(item: SlackImportItem): string {
  const from = item.source === 'reminder' ? 'a Slack reminder' : `the Slack list "${item.sourceName}"`;
  return item.url ? `Imported from ${from}.\n\n[Open in Slack](${item.url})` : `Imported from ${from}.`;
}

export function slackItemToTask(item: SlackImportItem, listId: string, uid: string, parentUid: string | null): TaskCreate {
  return {
    list_id: listId,
    uid,
    title: item.title,
    markdown: slackTaskNotes(item),
    completed: item.done,
    due_at: item.dueAt,
    parent_uid: parentUid,
  };
}

export interface SlackImportResult {
  listId: string;
  imported: string[];
  failed: { title: string; message: string }[];
}

/**
 * Create a Patchwork task for each picked item in the Slack list, making
 * that list first on `accountId` when it doesn't exist. Subtasks stay under
 * their parent when both are imported together.
 */
export function useImportSlackItems() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      items,
      listId,
      accountId,
    }: {
      items: SlackImportItem[];
      /** An existing destination list, or null to create the Slack list. */
      listId: string | null;
      accountId?: string;
    }): Promise<SlackImportResult> => {
      const store = useSettingsStore.getState();
      let destination = listId;
      if (!destination) {
        const list = await createTaskList({ name: SLACK_TASK_LIST_NAME, account_id: accountId });
        destination = list.id;
        store.setSlackTaskListId(list.id);
        void client.invalidateQueries({ queryKey: queryKeys.taskLists });
      }

      const uids = new Map<string, string>();
      const imported: string[] = [];
      const failed: SlackImportResult['failed'] = [];
      for (const item of parentsFirst(items)) {
        const uid = randomUuid();
        const parentUid = item.parentKey ? (uids.get(item.parentKey) ?? null) : null;
        try {
          await createTask(slackItemToTask(item, destination, uid, parentUid));
          uids.set(item.key, uid);
          imported.push(item.key);
        } catch (error) {
          failed.push({ title: item.title, message: error instanceof Error ? error.message : 'Could not be saved.' });
        }
      }
      if (imported.length > 0) useSettingsStore.getState().markSlackImported(imported);
      return { listId: destination, imported, failed };
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: queryKeys.tasks });
    },
  });
}
