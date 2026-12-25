import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo } from 'react';

import { AssistantChat } from '@/components/assistant/assistant-chat';
import { AssistantChangeSheet } from '@/components/boards/assistant-change-sheet';
import type { AssistantAdapter, Snapshot } from '@/features/assistant/types';
import { parseBoardRef, parseJiraBoardId } from '@/features/boards/model';
import type { BoardDetailState } from '@/features/boards/use-board-detail';
import type { JiraCredentials } from '@/lib/credentials-types';
import { handleJiraError } from '@/stores/jira-session-store';

import { issueRow } from './domain';
import { actionKeys, boardAssistantContext, describeAction, type BoardAssistantContext } from './plan';
import { askBoardAssistant, runStagedAction, type StagedAction } from './run';

/**
 * The Jira assistant for one board. It sees the board's shape, looks issues
 * up as it needs them, and can search the rest of the Jira site. Every
 * change waits for Apply; afterwards the issues it touched open one after
 * another for review.
 */
export function JiraAssistantChat({
  boardRef,
  detail,
  credentials,
  jira,
  voice,
}: {
  boardRef: string;
  detail: BoardDetailState;
  credentials: JiraCredentials;
  jira: NonNullable<BoardDetailState['jira']>;
  voice: boolean;
}) {
  const client = useQueryClient();
  const boardId = parseJiraBoardId(parseBoardRef(boardRef)?.id ?? '')?.boardId;
  const live = useMemo(
    () => boardAssistantContext(jira.board, jira.detail, { accountId: credentials.account.accountId, displayName: credentials.account.displayName }),
    [jira, credentials]
  );
  const boardTitle = detail.summary?.title ?? live.boardName;
  const firstName = credentials.account.displayName.split(' ')[0];

  function openReview(keys: string[]) {
    if (!keys.length) return;
    router.push({
      pathname: '/deck/issue/[key]',
      params: {
        key: keys[0],
        account: credentials.id,
        ...(boardId ? { board: String(boardId) } : {}),
        ...(keys.length > 1 ? { queue: keys.join(',') } : {}),
      },
    });
  }

  // A waiting plan keeps the board as it was asked about (`frozen`).
  const adapterFor = (frozen: Snapshot<BoardAssistantContext>): AssistantAdapter<StagedAction> => {
    const context = () => frozen.current ?? live;
    return {
    key: `board:${boardRef}`,
    href: `/deck/assistant/${encodeURIComponent(boardRef)}`,
    scope: 'jira',
    title: 'Jira assistant',
    subtitle: boardTitle,
    chip: { icon: 'view-column-outline', label: `${boardTitle} · ${live.issues.length} issues` },
    greeting: `Hi ${firstName}`,
    heading: `What should happen on ${boardTitle}?`,
    intro: `It looks through the ${live.issues.length} issues here, and the rest of Jira when it needs to, then drafts the changes. Nothing reaches Jira until you approve.`,
    suggestions: [
      { label: 'My sprint work', prompt: 'What is assigned to me in this sprint?', icon: 'account-search-outline' },
      { label: 'Open my in-progress', prompt: 'Open everything I have in progress', icon: 'layers-outline' },
      { label: 'Log a bug', prompt: 'Create a high priority bug: login crashes on Android, assign it to me', icon: 'bug-outline' },
      { label: 'Close finished sub-tasks', prompt: 'Move my finished sub-tasks to Done', icon: 'check-all' },
      { label: 'Split the biggest story', prompt: 'Break the biggest open story into sub-tasks', icon: 'file-tree-outline' },
      { label: "What's overdue?", prompt: "What's overdue or blocked on this board?", icon: 'alert-circle-outline' },
    ],
    placeholder: 'Ask the board',
    talkLabel: 'Talk to the board',
    thinking: 'Reading the board…',
    target: 'Jira',
    async ask({ request, attached, history, current, instructions, onLookup, signal }) {
      if (!current.length) frozen.current = live;
      return askBoardAssistant({ credentials, context: context(), request, attached, history, current: current.map((entry) => entry.action), instructions, onLookup, signal });
    },
    async apply(entry, { image }) {
      return runStagedAction(credentials, jira.board, jira.detail, entry, image);
    },
    afterApply() {
      void client.invalidateQueries({ queryKey: ['jira', 'board'] });
      void client.invalidateQueries({ queryKey: ['jira', 'issue'] });
      void client.invalidateQueries({ queryKey: ['jira', 'issue-sprint'] });
      frozen.current = null;
    },
    describe: (entry) => describeAction(entry.action, context()),
    detailLine: (entry) => (entry.action.type !== 'assign' && entry.resolved.assigneeName ? `Assignee: ${entry.resolved.assigneeName}` : undefined),
    deletes(entries) {
      const keys = entries.flatMap((entry) => (entry.action.type === 'delete_issue' ? [entry.action.key] : []));
      return keys.length ? { count: keys.length, title: 'Delete from Jira?', message: `This plan deletes ${keys.join(', ')}. Deleted issues can't be brought back.` } : null;
    },
    opensOnly: (entry) => entry.action.type === 'open',
    canOpen: (entry) => !!(entry.touched ?? actionKeys(entry.action)).length,
    open: (entries) => openReview([...new Set(entries.flatMap((entry) => entry.touched ?? actionKeys(entry.action)))]),
    reviewLabel(entries) {
      const keys = [...new Set(entries.flatMap((entry) => entry.touched ?? []))];
      return keys.length === 1 ? `Review ${keys[0]}` : `Review ${keys.length}`;
    },
    attachOptions: () =>
      context().issues.map((issue) => ({
        id: `issue:${issue.key}`,
        title: `${issue.key} ${issue.summary}`,
        subtitle: [issue.column, issue.assignee].filter(Boolean).join(' · '),
        icon: 'jira',
        group: issue.column ?? 'Issues',
      })),
    describeAttachment(id) {
      const issue = context().issues.find((candidate) => `issue:${candidate.key}` === id);
      if (!issue) return null;
      return [issueRow(issue).filter(Boolean).join(' | '), ...issue.subtasks.map((sub) => `  - [${sub.done ? 'x' : ' '}] ${sub.key} ${sub.summary}`)].join('\n');
    },
    details: ({ entry, index, total, locked, onToggle, onClose }) => (
      <AssistantChangeSheet entry={entry} context={context()} index={index} total={total} locked={locked} onToggle={onToggle} onOpen={openReview} onClose={onClose} />
    ),
    onError: (cause) => handleJiraError(cause, credentials.id),
    };
  };

  return <AssistantChat chatKey={`board:${boardRef}`} adapterFor={adapterFor} autoListen={voice} />;
}
