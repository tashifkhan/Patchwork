import { closeGitHubIssue, reopenGitHubIssue } from '@/api/github';
import { generateAssistantJson, localTimeContext, readAudioAttachment, readImageAttachment } from '@/features/ai/generate-tasks';
import { runAssistantLoop, type AssistantTurn, type LookupRecord } from '@/features/assistant/engine';
import { isLocalTaskId } from '@/features/tasks/local-tasks';
import type { Task, TaskUpdate } from '@/features/tasks/model';
import { taskRef } from '@/features/tasks/model';
import { createTaskList, createTaskWithChecklist, deleteTask, updateTask, updateTaskList } from '@/features/tasks/repository';
import { normalizeTags } from '@/features/tasks/tags';
import { cancelTaskReminder } from '@/lib/notifications';
import { addToRecycleBin, loadRecycleBin } from '@/lib/recycle-bin';
import { togglePatch } from '@/lib/task-actions';

import { todoDomain, taskRow, type TodoEnv } from './domain';
import { actionRefs, githubRef, parseTaskActions, type TaskAction } from './plan';

/** An action on the review card, with its state. */
export interface StagedTaskAction {
  id: string;
  action: TaskAction;
  enabled: boolean;
  /** Why it can't run as it stands. Blocked actions stay switched off. */
  problem?: string;
  status: 'idle' | 'running' | 'done' | 'failed';
  /** After applying: what happened, or what went wrong. */
  result?: string;
  /** To-dos created or changed, to open afterwards. */
  touched?: Task[];
}

export interface TaskAssistantAnswer {
  transcript: string;
  reply: string;
  actions: StagedTaskAction[];
  dropped: string[];
  lookups: LookupRecord[];
}

let nextId = 0;
const stagedId = () => `task-act-${Date.now().toString(36)}-${(nextId += 1)}`;

/** An attached to-do or GitHub issue, in full, for the prompt. */
export function describeAttachedTask(task: Task, env: TodoEnv): string {
  const notes = (task.markdown || task.description || '').trim();
  return [
    taskRow(task, env).filter(Boolean).join(' | '),
    notes ? `  notes: ${notes.length > 800 ? `${notes.slice(0, 800)}…` : notes}` : '',
    ...task.children.map((child) => `  - [${child.completed ? 'x' : ' '}] ${env.context.refOf.get(child) ?? ''} ${child.title}`),
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Ask the AI ladder for a plan from a typed request, a photo or a voice
 * note. It looks things up as it needs them (see the engine) and nothing
 * changes here.
 */
export async function askTaskAssistant(input: {
  env: TodoEnv;
  /** Where new to-dos go when the plan doesn't name a list. */
  defaultListId?: string;
  request: { text: string; image?: { uri: string; mimeType: string } } | { audioUri: string; mimeType: string };
  attached: string[];
  history: AssistantTurn[];
  current: TaskAction[];
  instructions?: string;
  onLookup?: (record: LookupRecord) => void;
  signal?: AbortSignal;
}): Promise<TaskAssistantAnswer> {
  const voice = 'audioUri' in input.request;
  const media =
    'audioUri' in input.request
      ? await readAudioAttachment(input.request.audioUri, input.request.mimeType)
      : input.request.image
        ? await readImageAttachment(input.request.image.uri, input.request.image.mimeType)
        : undefined;
  const result = await runAssistantLoop({
    domain: todoDomain,
    env: { ...input.env, deleted: loadRecycleBin },
    timeContext: localTimeContext(),
    request: 'text' in input.request ? { text: input.request.text, image: !!input.request.image } : { voice: true },
    attached: input.attached,
    history: input.history,
    current: input.current,
    instructions: input.instructions,
    onLookup: input.onLookup,
    signal: input.signal,
    // The voice note goes once; a photo goes every round so the model can keep reading it.
    generate: (prompt, round) => generateAssistantJson(prompt, voice && round > 0 ? undefined : media, input.signal),
  });
  if (voice && !result.transcript) return { transcript: '', reply: '', actions: [], dropped: [], lookups: result.lookups };
  const plan = parseTaskActions(result.actions, input.env.context);
  const actions = plan.actions.map((action): StagedTaskAction => {
    const staged: StagedTaskAction = { id: stagedId(), action, enabled: true, status: 'idle' };
    if (action.type === 'create_task' && !action.list && !action.parent && !input.defaultListId) {
      staged.problem = 'There is no list to add it to. Add a list first.';
      staged.enabled = false;
    }
    return staged;
  });
  return { transcript: result.transcript, reply: result.reply, actions, dropped: plan.dropped, lookups: result.lookups };
}

/** Apply one staged action. Resolves to what happened, for the row, and the to-dos worth opening. */
export async function runTaskAction(
  env: TodoEnv,
  staged: StagedTaskAction,
  defaultListId: string | undefined
): Promise<{ result: string; touched: Task[] }> {
  const { action } = staged;
  const { context } = env;
  const task = (ref: string) => {
    const found = context.byRef.get(ref);
    if (!found) throw new Error(`${ref} is no longer in your to-dos.`);
    return found;
  };
  switch (action.type) {
    case 'create_task': {
      const parent = action.parent ? task(action.parent) : undefined;
      const listId = parent?.list_id ?? action.list ?? defaultListId;
      if (!listId) throw new Error('There is no list to add it to.');
      const { progress, failed } = await createTaskWithChecklist(
        {
          list_id: listId,
          title: action.title,
          markdown: action.notes ?? '',
          tags: action.tags ? normalizeTags(action.tags) : [],
          due_at: action.due ?? null,
          start_at: action.start && action.due ? action.start : null,
          reminder_at: action.reminder ?? null,
          priority: action.priority ?? null,
          parent_uid: parent?.uid ?? null,
          rrule: action.repeat ?? null,
        },
        (action.subtasks ?? []).map((title) => ({ title }))
      );
      if (failed.length) {
        throw new Error(`Added it, but ${failed.length} checklist item${failed.length === 1 ? '' : 's'} failed: ${failed.map((item) => item.message).join(' ')}`);
      }
      const extra = action.subtasks?.length ? ` with ${action.subtasks.length} checklist item${action.subtasks.length === 1 ? '' : 's'}` : '';
      return { result: `Added${extra}`, touched: [progress.parent] };
    }
    case 'update_task': {
      const current = task(action.ref);
      const patch: TaskUpdate = { etag: current.etag };
      if (action.title) patch.title = action.title;
      if (action.notes) patch.markdown = action.notes;
      if (action.due !== undefined) patch.due_at = action.due;
      if (action.start !== undefined) patch.start_at = action.start;
      if (action.reminder !== undefined) patch.reminder_at = action.reminder;
      if (action.priority !== undefined) patch.priority = action.priority;
      if (action.pinned !== undefined) patch.pinned = action.pinned;
      if (action.repeat !== undefined) patch.rrule = action.repeat;
      if (action.addTags?.length || action.removeTags?.length) {
        const remove = new Set((action.removeTags ?? []).map((tag) => tag.toLowerCase()));
        patch.tags = normalizeTags([...current.tags.filter((tag) => !remove.has(tag.toLowerCase())), ...(action.addTags ?? [])]);
      }
      const updated = await updateTask(current.id, patch, current.account_id);
      return { result: 'Updated', touched: [updated] };
    }
    case 'set_done': {
      const touched: Task[] = [];
      let repeated = 0;
      await eachOf(action.refs, task, async (current) => {
        if (current.completed === action.done) return;
        // Ticking off a repeating to-do moves it to its next date, like the checkbox.
        const { patch, repeated: moved } = action.done ? togglePatch(current) : { patch: { completed: false, etag: current.etag }, repeated: false };
        if (moved) repeated += 1;
        touched.push(await updateTask(current.id, patch, current.account_id));
      });
      const base = action.done ? 'Ticked off' : 'Reopened';
      return { result: repeated ? `${base}. ${repeated} repeating moved to the next date` : base, touched };
    }
    case 'move_list': {
      const touched: Task[] = [];
      await eachOf(action.refs, task, async (current) => {
        touched.push(await updateTask(current.id, { list_id: action.list, etag: current.etag }, current.account_id));
      });
      const name = context.lists.find((list) => list.id === action.list)?.name;
      return { result: name ? `Moved to ${name}` : 'Moved', touched };
    }
    case 'delete_task': {
      const binned: Task[] = [];
      await eachOf(action.refs, task, async (current) => {
        await deleteTask(current.id, current.account_id, current.etag);
        if (!isLocalTaskId(current.id)) binned.push(current);
        void cancelTaskReminder(taskRef(current)).catch(() => {});
      });
      if (binned.length) await addToRecycleBin(binned).catch(() => {});
      return { result: 'Deleted. Restore from the recycle bin in Settings', touched: [] };
    }
    case 'open':
      return { result: 'Opened', touched: actionRefs(action).map(task) };
    case 'create_list': {
      // New lists go to the same account as the default list.
      const account = context.lists.find((list) => list.id === defaultListId)?.account;
      await createTaskList({ name: action.name, ...(account ? { account_id: account } : {}) });
      return { result: 'List added', touched: [] };
    }
    case 'rename_list':
      await updateTaskList(action.list, { name: action.name });
      return { result: 'Renamed', touched: [] };
    case 'github_state': {
      const failures: string[] = [];
      for (const ref of action.refs) {
        const issue = context.githubByRef.get(ref);
        if (!issue) {
          failures.push(`${ref} is gone.`);
          continue;
        }
        try {
          await (action.state === 'closed' ? closeGitHubIssue : reopenGitHubIssue)(issue.repo, issue.number, issue.accountId);
        } catch (error) {
          failures.push(`${githubRef(issue)}: ${error instanceof Error ? error.message : 'failed'}`);
        }
      }
      if (failures.length) throw new Error(failures.join(' '));
      return { result: action.state === 'closed' ? 'Closed on GitHub' : 'Reopened on GitHub', touched: [] };
    }
  }
}

/** Run `work` for each to-do in turn; one failure doesn't stop the rest, but is reported. */
async function eachOf(refs: string[], resolve: (ref: string) => Task, work: (task: Task) => Promise<unknown>) {
  const failures: string[] = [];
  for (const ref of refs) {
    let current: Task;
    try {
      current = resolve(ref);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : `${ref} is gone.`);
      continue;
    }
    try {
      await work(current);
    } catch (error) {
      failures.push(`"${current.title}": ${error instanceof Error ? error.message : 'failed'}`);
    }
  }
  if (failures.length) {
    throw new Error(
      failures.length === refs.length ? failures.join(' ') : `${refs.length - failures.length} of ${refs.length} done. ${failures.join(' ')}`
    );
  }
}
