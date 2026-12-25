import {
  assignJiraIssue,
  createJiraIssue,
  createJiraSubtask,
  uploadJiraAttachment,
  deleteJiraIssue,
  fetchJiraIssue,
  fetchJiraIssueTypes,
  fetchJiraPriorities,
  moveJiraIssueUnderParent,
  moveJiraIssuesToSprint,
  promoteJiraSubtask,
  searchJiraAssignableUsers,
  setJiraIssueDone,
  transitionJiraIssue,
  updateJiraIssue,
  defaultIssueType,
  type JiraBoard,
  type JiraBoardDetail,
  type JiraIssueType,
} from '@/api/jira';
import { generateAssistantJson, localTimeContext, readAudioAttachment, readImageAttachment } from '@/features/ai/generate-tasks';
import { runAssistantLoop, type AssistantTurn, type LookupRecord } from '@/features/assistant/engine';
import type { JiraCredentials } from '@/lib/credentials-types';

import { jiraDomain } from './domain';
import {
  actionKeys,
  parseBoardActions,
  type AssigneeRef,
  type BoardAction,
  type BoardAssistantContext,
} from './plan';

/** An action on the review screen, with what the runner needs to apply it. */
export interface StagedAction {
  id: string;
  action: BoardAction;
  enabled: boolean;
  /** Ids looked up from names, so the card can show who and what for real. */
  resolved: {
    assigneeId?: string | null;
    assigneeName?: string;
    priorityId?: string;
    priorityName?: string;
    issueTypeId?: string;
    issueTypeName?: string;
  };
  /** Why it can't run as it stands (no one by that name, say). Blocked actions stay switched off. */
  problem?: string;
  /** A softer note: what the runner chose in its place. */
  note?: string;
  status: 'idle' | 'running' | 'done' | 'failed';
  /** After applying: what happened, or what went wrong. */
  result?: string;
  /** Keys created or changed, for the review queue. */
  touched?: string[];
}

export interface AssistantAnswer {
  transcript: string;
  reply: string;
  actions: StagedAction[];
  dropped: string[];
  lookups: LookupRecord[];
}

let nextId = 0;
const stagedId = () => `act-${Date.now().toString(36)}-${(nextId += 1)}`;

/**
 * Ask the AI ladder for a plan from a typed request, a photo or a voice
 * note. The model sees the board's shape and looks issues up as it needs
 * them (see the engine). Then the plan is checked against the board and the
 * people, priorities and issue types it names are looked up. Nothing in
 * Jira changes here.
 */
export async function askBoardAssistant(input: {
  credentials: JiraCredentials;
  context: BoardAssistantContext;
  request: { text: string; image?: { uri: string; mimeType: string } } | { audioUri: string; mimeType: string };
  attached: string[];
  history: AssistantTurn[];
  current: BoardAction[];
  /** Saved custom instructions, sent with every request. */
  instructions?: string;
  onLookup?: (record: LookupRecord) => void;
  signal?: AbortSignal;
}): Promise<AssistantAnswer> {
  const voice = 'audioUri' in input.request;
  const media =
    'audioUri' in input.request
      ? await readAudioAttachment(input.request.audioUri, input.request.mimeType)
      : input.request.image
        ? await readImageAttachment(input.request.image.uri, input.request.image.mimeType)
        : undefined;
  const result = await runAssistantLoop({
    domain: jiraDomain,
    env: { context: input.context, credentials: input.credentials },
    timeContext: localTimeContext(),
    request: 'text' in input.request ? { text: input.request.text, image: !!input.request.image } : { voice: true },
    attached: input.attached,
    history: input.history,
    current: input.current,
    instructions: input.instructions,
    onLookup: input.onLookup,
    signal: input.signal,
    generate: (prompt, round) => generateAssistantJson(prompt, voice && round > 0 ? undefined : media, input.signal),
  });
  // No speech heard: no plan, whatever else the model wrote.
  if (voice && !result.transcript) return { transcript: '', reply: '', actions: [], dropped: [], lookups: result.lookups };
  const plan = parseBoardActions(result.actions, input.context);
  const actions = await prepareActions(input.credentials, input.context, plan.actions);
  return { transcript: result.transcript, reply: result.reply, actions, dropped: plan.dropped, lookups: result.lookups };
}

/** Look up names the plan uses. Lookups that fail block just that action. */
export async function prepareActions(
  credentials: JiraCredentials,
  context: BoardAssistantContext,
  actions: BoardAction[]
): Promise<StagedAction[]> {
  let priorities: Promise<{ id: string; name: string }[]> | undefined;
  let types: Promise<JiraIssueType[]> | undefined;
  const people = new Map<string, Promise<{ id: string | null; name: string } | null>>();

  const person = (ref: AssigneeRef) => {
    if (ref === 'me') return Promise.resolve({ id: credentials.account.accountId, name: 'you' });
    if (ref === 'none') return Promise.resolve({ id: null, name: 'nobody' });
    const lower = ref.toLowerCase();
    const known =
      context.people.find((candidate) => candidate.displayName.toLowerCase() === lower) ??
      context.people.find((candidate) => candidate.displayName.toLowerCase().split(/\s+/).includes(lower)) ??
      context.people.find((candidate) => candidate.displayName.toLowerCase().includes(lower));
    if (known) return Promise.resolve({ id: known.accountId, name: known.displayName });
    if (!people.has(lower)) {
      people.set(
        lower,
        searchJiraAssignableUsers(credentials, { projectKey: context.projectKey }, ref)
          .then((users) => (users[0] ? { id: users[0].accountId, name: users[0].displayName } : null))
          .catch(() => null)
      );
    }
    return people.get(lower)!;
  };
  const priority = async (name: string) => {
    priorities ??= fetchJiraPriorities(credentials).catch(() => []);
    const lower = name.toLowerCase();
    return (await priorities).find((candidate) => candidate.name.toLowerCase() === lower);
  };
  const issueType = async (name: string | undefined) => {
    if (!context.projectKey) return undefined;
    types ??= fetchJiraIssueTypes(credentials, context.projectKey).catch(() => []);
    const all = await types;
    const lower = name?.toLowerCase();
    return { match: lower ? all.find((candidate) => candidate.name.toLowerCase() === lower) : undefined, fallback: defaultIssueType(all) };
  };

  return Promise.all(
    actions.map(async (action): Promise<StagedAction> => {
      const staged: StagedAction = { id: stagedId(), action, enabled: true, resolved: {}, status: 'idle' };
      const who = 'assignee' in action ? action.assignee : undefined;
      if (who) {
        const found = await person(who);
        if (found) {
          staged.resolved.assigneeId = found.id;
          staged.resolved.assigneeName = found.name;
        } else {
          staged.problem = `No one called "${who}" can be assigned in ${context.projectKey ?? 'this project'}.`;
        }
      }
      const wantedPriority = 'priority' in action ? action.priority : undefined;
      if (wantedPriority) {
        const found = await priority(wantedPriority);
        if (found) {
          staged.resolved.priorityId = found.id;
          staged.resolved.priorityName = found.name;
        } else {
          staged.note = `Jira has no "${wantedPriority}" priority, so it keeps the default.`;
        }
      }
      if (action.type === 'create_issue') {
        if (!context.projectKey) staged.problem = 'This board is not tied to one project, so Patchwork cannot add to it.';
        const type = await issueType(action.issueType);
        const chosen = type?.match ?? type?.fallback;
        if (chosen) {
          staged.resolved.issueTypeId = chosen.id;
          staged.resolved.issueTypeName = chosen.name;
          if (action.issueType && !type?.match) staged.note = `No "${action.issueType}" type here, so it's a ${chosen.name}.`;
        }
      }
      if (staged.problem) staged.enabled = false;
      return staged;
    })
  );
}

/**
 * Apply one staged action to Jira. Resolves to what changed (for the card),
 * and every key worth reviewing afterwards.
 */
export async function runStagedAction(
  credentials: JiraCredentials,
  board: JiraBoard,
  detail: JiraBoardDetail | undefined,
  staged: StagedAction,
  /** The photo sent with the request; created issues get it attached. */
  image?: { uri: string; mimeType: string; name: string }
): Promise<{ result: string; touched: string[] }> {
  const { action, resolved } = staged;
  const column = (name: string) => {
    const found = detail?.columns.find((candidate) => candidate.name === name);
    if (!found) throw new Error(`The ${name} column is not on this board any more.`);
    return found;
  };
  const sprintId = (sprint: string | undefined) => (sprint && sprint !== 'backlog' ? Number(sprint) : undefined);
  switch (action.type) {
    case 'create_issue': {
      const created = await createJiraIssue(credentials, {
        board,
        summary: action.summary,
        description: action.description,
        issueTypeId: resolved.issueTypeId,
        priorityId: resolved.priorityId,
        labels: action.labels,
        duedate: action.dueDate ?? null,
        ...(resolved.assigneeId !== undefined ? { assigneeId: resolved.assigneeId } : {}),
        column: action.column ? column(action.column) : undefined,
        firstColumn: detail?.columns[0],
        // Like the column's own Create: the sprint asked for, else the one
        // being viewed, else the active sprint; "backlog" leaves it there.
        sprintId:
          action.sprint === 'backlog'
            ? undefined
            : (sprintId(action.sprint) ??
              (detail?.view.kind === 'sprint'
                ? detail.view.sprintId
                : detail?.view.kind === 'board'
                  ? detail.sprints.find((sprint) => sprint.state === 'active')?.id
                  : undefined)),
      });
      const subtasks: string[] = [];
      const failed: string[] = [];
      if (image) {
        try {
          await uploadJiraAttachment(credentials, created.key, image);
        } catch (error) {
          failed.push(`The image: ${error instanceof Error ? error.message : 'upload failed'}`);
        }
      }
      for (const summary of action.subtasks ?? []) {
        try {
          subtasks.push((await createJiraSubtask(credentials, { parentKey: created.key, summary })).key);
        } catch (error) {
          failed.push(`"${summary}": ${error instanceof Error ? error.message : 'failed'}`);
        }
      }
      if (failed.length) {
        throw new Error(`Created ${created.key}, but ${failed.length} step${failed.length === 1 ? '' : 's'} failed. ${failed.join(' ')}`);
      }
      return {
        result: `Created ${created.key}${image ? ' with the image' : ''}${subtasks.length ? `${image ? ' and' : ' with'} ${subtasks.length} sub-tasks` : ''}`,
        touched: [created.key],
      };
    }
    case 'create_subtask': {
      const created = await createJiraSubtask(credentials, {
        parentKey: action.parent,
        summary: action.summary,
        description: action.description,
        ...(resolved.assigneeId !== undefined ? { assigneeId: resolved.assigneeId } : {}),
      });
      return { result: `Created ${created.key} under ${action.parent}`, touched: [action.parent] };
    }
    case 'move_column': {
      const target = column(action.column);
      await eachKey(action.keys, (key) => transitionJiraIssue(credentials, key, target));
      return { result: `Moved to ${action.column}`, touched: action.keys };
    }
    case 'move_sprint': {
      await moveJiraIssuesToSprint(credentials, action.keys, sprintId(action.sprint) ?? null);
      return { result: action.sprint === 'backlog' ? 'Moved to the backlog' : 'Moved to the sprint', touched: action.keys };
    }
    case 'update_issue': {
      let labels: string[] | undefined;
      if (action.addLabels?.length || action.removeLabels?.length) {
        const current = (await fetchJiraIssue(credentials, action.key)).labels;
        const remove = new Set((action.removeLabels ?? []).map((label) => label.toLowerCase()));
        labels = [...current.filter((label) => !remove.has(label.toLowerCase())), ...(action.addLabels ?? [])];
      }
      await updateJiraIssue(credentials, action.key, {
        summary: action.summary,
        description: action.description,
        priorityId: resolved.priorityId,
        labels,
        ...(action.dueDate !== undefined ? { duedate: action.dueDate } : {}),
      });
      return { result: `Updated ${action.key}`, touched: [action.key] };
    }
    case 'assign': {
      if (resolved.assigneeId === undefined) throw new Error('Nobody to assign.');
      await eachKey(action.keys, (key) => assignJiraIssue(credentials, key, resolved.assigneeId ?? null));
      return { result: resolved.assigneeId ? `Assigned to ${resolved.assigneeName}` : 'Unassigned', touched: action.keys };
    }
    case 'set_done': {
      await eachKey(action.keys, (key) => setJiraIssueDone(credentials, key, action.done));
      return { result: action.done ? 'Marked done' : 'Reopened', touched: action.keys };
    }
    case 'make_subtask': {
      await moveJiraIssueUnderParent(credentials, action.key, action.parent);
      return { result: `${action.key} is now under ${action.parent}`, touched: [action.parent, action.key] };
    }
    case 'promote_subtask': {
      await promoteJiraSubtask(credentials, action.key);
      return { result: `${action.key} is its own issue now`, touched: [action.key] };
    }
    case 'delete_issue': {
      await deleteJiraIssue(credentials, action.key);
      return { result: `Deleted ${action.key}`, touched: [] };
    }
    case 'open':
      return { result: 'Ready to review', touched: actionKeys(action) };
  }
}

/** Run `work` for each key in turn; one failure doesn't stop the rest, but is reported. */
async function eachKey(keys: string[], work: (key: string) => Promise<unknown>) {
  const failures: string[] = [];
  for (const key of keys) {
    try {
      await work(key);
    } catch (error) {
      failures.push(`${key}: ${error instanceof Error ? error.message : 'failed'}`);
    }
  }
  if (failures.length) {
    throw new Error(
      failures.length === keys.length ? failures.join(' ') : `${keys.length - failures.length} of ${keys.length} done. ${failures.join(' ')}`
    );
  }
}
