import { generateBoardAssistantJson, localTimeContext, readAudioAttachment, readImageAttachment } from '@/features/ai/generate-tasks';
import type { Task, TaskUpdate } from '@/features/tasks/model';
import { isLocalTaskId } from '@/features/tasks/local-tasks';
import { taskRef } from '@/features/tasks/model';
import { createTaskWithChecklist, deleteTask, updateTask } from '@/features/tasks/repository';
import { normalizeTags } from '@/features/tasks/tags';
import { cancelTaskReminder } from '@/lib/notifications';
import { addToRecycleBin } from '@/lib/recycle-bin';
import { togglePatch } from '@/lib/task-actions';

import {
  actionRefs,
  buildTaskAssistantPrompt,
  parseTaskPlan,
  type AssistantTurn,
  type TaskAction,
  type TaskAssistantContext,
} from './plan';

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
}

let nextId = 0;
const stagedId = () => `task-act-${Date.now().toString(36)}-${(nextId += 1)}`;

/**
 * Ask the AI ladder for a plan from a typed request, a photo or a voice
 * note, and check it against the user's to-dos. Nothing changes here.
 */
export async function askTaskAssistant(input: {
  context: TaskAssistantContext;
  /** Where new to-dos go when the plan doesn't name a list. */
  defaultListId?: string;
  request: { text: string; image?: { uri: string; mimeType: string } } | { audioUri: string; mimeType: string };
  history: AssistantTurn[];
  current: TaskAction[];
  instructions?: string;
}): Promise<TaskAssistantAnswer> {
  const typed = 'text' in input.request ? input.request.text : undefined;
  const prompt = buildTaskAssistantPrompt({
    context: input.context,
    timeContext: localTimeContext(),
    request: typed,
    history: input.history,
    current: input.current,
    image: 'image' in input.request && input.request.image != null,
    instructions: input.instructions,
  });
  const attachment =
    'audioUri' in input.request
      ? await readAudioAttachment(input.request.audioUri, input.request.mimeType)
      : input.request.image
        ? await readImageAttachment(input.request.image.uri, input.request.image.mimeType)
        : undefined;
  const json = await generateBoardAssistantJson(prompt, attachment);
  const plan = parseTaskPlan(json, input.context);
  if (!typed && !plan.transcript) return { transcript: '', reply: '', actions: [], dropped: [] };
  const actions = plan.actions.map((action): StagedTaskAction => {
    const staged: StagedTaskAction = { id: stagedId(), action, enabled: true, status: 'idle' };
    if (action.type === 'create_task' && !action.list && !action.parent && !input.defaultListId) {
      staged.problem = 'There is no list to add it to. Add a list first.';
      staged.enabled = false;
    }
    return staged;
  });
  return { transcript: typed ?? plan.transcript, reply: plan.reply, actions, dropped: plan.dropped };
}

/** Apply one staged action. Resolves to what happened, for the row, and the to-dos worth opening. */
export async function runTaskAction(
  context: TaskAssistantContext,
  staged: StagedTaskAction,
  defaultListId: string | undefined
): Promise<{ result: string; touched: Task[] }> {
  const { action } = staged;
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
          reminder_at: action.reminder ?? null,
          priority: action.priority ?? null,
          parent_uid: parent?.uid ?? null,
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
      if (action.reminder !== undefined) patch.reminder_at = action.reminder;
      if (action.priority !== undefined) patch.priority = action.priority;
      if (action.pinned !== undefined) patch.pinned = action.pinned;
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
      await eachRef(context, action.refs, async (current) => {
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
      await eachRef(context, action.refs, async (current) => {
        touched.push(await updateTask(current.id, { list_id: action.list, etag: current.etag }, current.account_id));
      });
      const name = context.lists.find((list) => list.id === action.list)?.name;
      return { result: name ? `Moved to ${name}` : 'Moved', touched };
    }
    case 'delete_task': {
      const binned: Task[] = [];
      await eachRef(context, action.refs, async (current) => {
        await deleteTask(current.id, current.account_id, current.etag);
        if (!isLocalTaskId(current.id)) binned.push(current);
        void cancelTaskReminder(taskRef(current)).catch(() => {});
      });
      if (binned.length) await addToRecycleBin(binned).catch(() => {});
      return { result: 'Deleted. Restore from the recycle bin in Settings', touched: [] };
    }
    case 'open':
      return { result: 'Opened', touched: actionRefs(action).map(task) };
  }
}

/** Run `work` for each to-do in turn; one failure doesn't stop the rest, but is reported. */
async function eachRef(context: TaskAssistantContext, refs: string[], work: (task: Task) => Promise<unknown>) {
  const failures: string[] = [];
  for (const ref of refs) {
    const task = context.byRef.get(ref);
    if (!task) {
      failures.push(`${ref} is gone.`);
      continue;
    }
    try {
      await work(task);
    } catch (error) {
      failures.push(`"${task.title}": ${error instanceof Error ? error.message : 'failed'}`);
    }
  }
  if (failures.length) {
    throw new Error(
      failures.length === refs.length ? failures.join(' ') : `${refs.length - failures.length} of ${refs.length} done. ${failures.join(' ')}`
    );
  }
}
