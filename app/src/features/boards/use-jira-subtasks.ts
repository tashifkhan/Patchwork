import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import {
  createJiraSubtask,
  moveJiraIssueUnderParent,
  promoteJiraSubtask,
  searchJiraParentIssues,
  setJiraIssueDone,
  type JiraIssue,
  type JiraIssueDetail,
} from '@/api/jira';
import type { JiraCredentials } from '@/lib/credentials-types';
import { haptics } from '@/lib/haptics';
import { handleJiraError } from '@/stores/jira-session-store';

const DEBOUNCE_MS = 250;

/**
 * Issues that can take sub-tasks, typed into as you go, for the "Move under"
 * picker. Only runs while `enabled` (the sheet is open).
 */
export function useJiraParentSearch(
  credentials: JiraCredentials | null,
  input: { projectKey?: string; exclude?: string[] },
  enabled: boolean
) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [allProjects, setAllProjects] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);
  const projectKey = allProjects ? undefined : input.projectKey;
  const results = useQuery<JiraIssue[]>({
    queryKey: ['jira', 'parents', credentials?.id, projectKey ?? '*', debounced],
    queryFn: ({ signal }) =>
      searchJiraParentIssues(credentials!, { projectKey, query: debounced, exclude: input.exclude }, signal),
    enabled: enabled && credentials != null,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  return {
    query,
    setQuery,
    allProjects,
    setAllProjects,
    issues: (results.data ?? []).filter((issue) => !input.exclude?.includes(issue.key)),
    loading: results.isFetching || query.trim() !== debounced,
    error: results.error,
  };
}

/**
 * Sub-task changes for one Jira login: add, tick, move under another parent,
 * and promote to a standard issue. Each refreshes the issues involved and any
 * loaded board, and reports failures through `onError`.
 */
export function useJiraSubtaskActions(credentials: JiraCredentials | null, onError: (message: string) => void) {
  const client = useQueryClient();
  const accountId = credentials?.id ?? '';

  function refresh(keys: (string | undefined)[]) {
    for (const key of keys) {
      if (key) void client.invalidateQueries({ queryKey: ['jira', 'issue', accountId, key] });
    }
    void client.invalidateQueries({ queryKey: ['jira', 'board'] });
  }
  function fail(error: unknown) {
    haptics.error();
    handleJiraError(error, accountId);
    onError(error instanceof Error ? error.message : 'Jira did not accept that.');
  }
  function need() {
    if (!credentials) throw new Error('Connect the Jira account this issue belongs to.');
    return credentials;
  }

  const add = useMutation({
    mutationFn: (input: { parentKey: string; summary: string }) => createJiraSubtask(need(), input),
    onSuccess: (_created, input) => {
      haptics.success();
      refresh([input.parentKey]);
    },
    onError: fail,
  });

  const toggle = useMutation({
    mutationFn: (input: { key: string; done: boolean; parentKey?: string }) =>
      setJiraIssueDone(need(), input.key, input.done),
    // The tick lands at once; a refusal from the workflow puts it back.
    onMutate: async (input) => {
      if (!input.parentKey) return { previous: undefined, queryKey: undefined };
      const queryKey: readonly unknown[] = ['jira', 'issue', accountId, input.parentKey];
      await client.cancelQueries({ queryKey });
      const previous = client.getQueryData<JiraIssueDetail>(queryKey);
      if (previous) {
        client.setQueryData<JiraIssueDetail>(queryKey, {
          ...previous,
          subtasks: previous.subtasks.map((sub) =>
            sub.key === input.key ? { ...sub, category: input.done ? 'done' : 'new' } : sub
          ),
        });
      }
      return { previous, queryKey };
    },
    onSuccess: (_result, input) => {
      if (input.done) haptics.success();
      refresh([input.key, input.parentKey]);
    },
    onError: (error, _input, context) => {
      if (context?.previous && context.queryKey) client.setQueryData(context.queryKey, context.previous);
      fail(error);
    },
  });

  const moveUnder = useMutation({
    mutationFn: (input: { key: string; parentKey: string; fromParentKey?: string }) =>
      moveJiraIssueUnderParent(need(), input.key, input.parentKey),
    onSuccess: (_result, input) => {
      haptics.success();
      refresh([input.key, input.parentKey, input.fromParentKey]);
    },
    onError: fail,
  });

  const promote = useMutation({
    mutationFn: (input: { key: string; fromParentKey?: string }) => promoteJiraSubtask(need(), input.key),
    onSuccess: (_result, input) => {
      haptics.success();
      refresh([input.key, input.fromParentKey]);
    },
    onError: fail,
  });

  return { add, toggle, moveUnder, promote };
}
