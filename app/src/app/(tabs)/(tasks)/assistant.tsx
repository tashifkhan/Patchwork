import { useQueryClient } from '@tanstack/react-query';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { AssistantChat } from '@/components/assistant/assistant-chat';
import { LoadingState } from '@/components/ui/loading';
import { rows } from '@/features/assistant/engine';
import { stamp } from '@/features/assistant/ranges';
import type { AssistantAdapter, AttachOption, Snapshot } from '@/features/assistant/types';
import { fetchGitHubIssues } from '@/api/github';
import { useGitHubInputs, useGitHubIssues } from '@/features/github/queries';
import { taskRow, type TodoEnv } from '@/features/tasks/assistant/domain';
import { describeTaskAction, githubRef, taskAssistantContext } from '@/features/tasks/assistant/plan';
import { askTaskAssistant, describeAttachedTask, runTaskAction, type StagedTaskAction } from '@/features/tasks/assistant/run';
import { taskRef } from '@/features/tasks/model';
import { useTaskLists, useTasks } from '@/features/tasks/queries';
import { listDeviceEvents } from '@/lib/device-events';
import { queryKeys } from '@/lib/query-client';
import { useSettingsStore } from '@/stores/settings-store';

/**
 * The to-do assistant: to-dos and lists, the phone's calendars and GitHub
 * issues. Say or type what you want ("push the dentist to Friday and tick
 * off groceries", "plan my week around my meetings"); it looks up what it
 * needs and drafts a plan. Nothing changes until Apply, and deletes go to
 * the recycle bin.
 */
export default function TodoAssistantScreen() {
  const { voice } = useLocalSearchParams<{ voice?: string }>();
  const client = useQueryClient();
  const tasks = useTasks().data;
  const lists = useTaskLists().data;
  const github = useGitHubIssues().data?.issues;
  const { repositories, scope, authenticated, viewerLogin, connection } = useGitHubInputs();
  const canReadGitHub = repositories.length > 0 && (authenticated || connection.status === 'disconnected');
  const aiDefaultListId = useSettingsStore((state) => state.aiDefaultListId);
  const deviceEvents = useSettingsStore((state) => state.deviceEvents);
  const hiddenCalendars = useSettingsStore((state) => state.hiddenEventCalendars);
  const mondayFirst = useSettingsStore((state) => state.weekStartsMonday);

  const live = useMemo<TodoEnv | null>(
    () =>
      tasks && lists
        ? {
            context: taskAssistantContext(tasks, lists, github ?? []),
            githubHistory: canReadGitHub
              ? (state) => fetchGitHubIssues({ repositories, scope, state, authenticated, viewerLogin })
              : undefined,
            events: deviceEvents ? (from, to) => listDeviceEvents(from, to, hiddenCalendars) : null,
            mondayFirst,
          }
        : null,
    [tasks, lists, github, deviceEvents, hiddenCalendars, mondayFirst, canReadGitHub, repositories, scope, authenticated, viewerLogin]
  );
  const defaultListId = live
    ? live.context.lists.some((list) => list.id === aiDefaultListId)
      ? (aiDefaultListId ?? undefined)
      : live.context.lists[0]?.id
    : undefined;

  if (!live) {
    return (
      <>
        <Stack.Screen options={{ title: 'Assistant' }} />
        <LoadingState message="Reading your to-dos…" />
      </>
    );
  }

  const openCount = live.context.tasks.filter((task) => !task.completed).length;

  // A waiting plan keeps the to-dos it was made against (`frozen`). A new
  // request with no plan waiting reads them fresh.
  const adapterFor = (frozen: Snapshot<TodoEnv>): AssistantAdapter<StagedTaskAction> => {
    const env = () => frozen.current ?? live;
    return {
    key: 'todos',
    href: '/assistant',
    scope: 'todos',
    title: 'Assistant',
    subtitle: 'To-dos, calendar and GitHub',
    chip: { icon: 'format-list-checks', label: `${openCount} open to-do${openCount === 1 ? '' : 's'}` },
    greeting: 'Assistant',
    heading: 'What should we sort out?',
    intro: `It looks through your ${openCount} open to-dos, your calendar and GitHub as it needs to, then drafts the changes. Nothing changes until you approve.`,
    suggestions: [
      { label: "What's due today?", prompt: "What's due today and what's overdue?", icon: 'calendar-today' },
      { label: 'Push overdue to tomorrow', prompt: 'Move everything overdue to tomorrow', icon: 'calendar-arrow-right' },
      { label: 'Plan around meetings', prompt: "Block time today for my most important to-dos around tomorrow's meetings", icon: 'calendar-clock' },
      { label: 'Clear finished', prompt: 'Delete all my finished to-dos', icon: 'broom' },
      { label: 'Find duplicates', prompt: 'Find duplicate to-dos and delete the extra copies', icon: 'content-duplicate' },
      { label: 'GitHub to to-dos', prompt: 'Make to-dos for the GitHub issues assigned to me', icon: 'github' },
    ],
    placeholder: 'Ask about your to-dos',
    talkLabel: 'Talk to the assistant',
    thinking: 'Reading your to-dos…',
    target: 'your to-dos',
    async ask({ request, attached, history, current, instructions, onLookup, signal }) {
      if (!current.length) frozen.current = live;
      return askTaskAssistant({ env: env(), defaultListId, request, attached, history, current: current.map((entry) => entry.action), instructions, onLookup, signal });
    },
    async apply(entry) {
      return runTaskAction(env(), entry, defaultListId);
    },
    afterApply() {
      void client.invalidateQueries({ queryKey: queryKeys.tasks });
      void client.invalidateQueries({ queryKey: queryKeys.taskLists });
      void client.invalidateQueries({ queryKey: queryKeys.githubIssues });
      frozen.current = null;
    },
    describe: (entry) => describeTaskAction(entry.action, env().context),
    deletes(entries) {
      const count = entries.reduce((sum, entry) => sum + (entry.action.type === 'delete_task' ? entry.action.refs.length : 0), 0);
      return count
        ? { count, title: count === 1 ? 'Delete 1 to-do?' : `Delete ${count} to-dos?`, message: 'Deleted to-dos go to the recycle bin in Settings, so you can bring them back.' }
        : null;
    },
    opensOnly: (entry) => entry.action.type === 'open',
    canOpen: (entry) => !!entry.touched?.length,
    open(entries) {
      const first = entries.flatMap((entry) => entry.touched ?? [])[0];
      if (first) router.push({ pathname: '/task/[uid]', params: { ...taskRef(first) } });
    },
    reviewLabel: (entries) => (entries.flatMap((entry) => entry.touched ?? []).length === 1 ? 'Open it' : 'Open first'),
    attachOptions() {
      const { context } = env();
      const options: AttachOption[] = [];
      for (const list of context.lists) {
        const open = context.tasks.filter((task) => task.list_id === list.id && !task.completed).length;
        options.push({ id: `list:${list.id}`, title: list.name, subtitle: `${open} open`, icon: 'format-list-bulleted', group: 'Lists' });
      }
      for (const task of context.tasks) {
        if (task.completed) continue;
        const ref = context.refOf.get(task)!;
        const due = stamp(task.due_at);
        options.push({ id: `todo:${ref}`, title: task.title, subtitle: [task.list_name, due].filter(Boolean).join(' · '), icon: 'checkbox-blank-circle-outline', group: 'To-dos' });
      }
      for (const issue of context.github) {
        if (issue.state !== 'open') continue;
        options.push({ id: `gh:${githubRef(issue)}`, title: issue.title, subtitle: githubRef(issue), icon: 'github', group: 'GitHub issues' });
      }
      return options;
    },
    describeAttachment(id) {
      const current = env();
      const { context } = current;
      if (id.startsWith('todo:')) {
        const task = context.byRef.get(id.slice(5));
        return task ? describeAttachedTask(task, current) : null;
      }
      if (id.startsWith('list:')) {
        const list = context.lists.find((candidate) => candidate.id === id.slice(5));
        if (!list) return null;
        const inList = context.tasks.filter((task) => task.list_id === list.id && !task.completed);
        return `List "${list.name}", ${inList.length} open:\n${rows(inList.map((task) => taskRow(task, current)), inList.length, 60)}`;
      }
      if (id.startsWith('gh:')) {
        const issue = context.githubByRef.get(id.slice(3));
        if (!issue) return null;
        const body = issue.body.trim();
        return `${githubRef(issue)} | ${issue.title} | ${issue.state} | ${issue.html_url}\n  ${body ? (body.length > 800 ? `${body.slice(0, 800)}…` : body) : '(no description)'}`;
      }
      return null;
    },
    };
  };

  return <AssistantChat chatKey="todos" adapterFor={adapterFor} autoListen={voice === '1'} />;
}
