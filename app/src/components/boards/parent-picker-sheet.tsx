import { Image } from 'expo-image';
import { useMemo } from 'react';

import { jiraImageHeaders, type JiraIssue } from '@/api/jira';
import { PickerSheet, type PickerSheetItem } from '@/components/boards/picker-sheet';
import { useJiraParentSearch } from '@/features/boards/use-jira-subtasks';
import type { JiraCredentials } from '@/lib/credentials-types';
import { View } from '@/tw';

/**
 * Pick the issue to put another one under. Lists issues in the same project
 * that can hold sub-tasks, newest first; typing searches by text or key, and
 * one row widens the search to every project on the site.
 */
export function ParentPickerSheet({
  visible,
  credentials,
  issueKey,
  projectKey,
  currentParentKey,
  title = 'Move under',
  onPick,
  onClose,
}: {
  visible: boolean;
  credentials: JiraCredentials | null;
  /** The issue being moved; never offered as its own parent. */
  issueKey: string;
  projectKey?: string;
  currentParentKey?: string;
  title?: string;
  onPick: (parent: JiraIssue) => void;
  onClose: () => void;
}) {
  const search = useJiraParentSearch(credentials, { projectKey, exclude: [issueKey] }, visible);
  const headers = useMemo(() => (credentials ? jiraImageHeaders(credentials) : undefined), [credentials]);

  const items: PickerSheetItem[] = [
    ...(projectKey
      ? [
          {
            key: 'scope',
            label: search.allProjects ? `Only ${projectKey}` : 'Search every project',
            subtitle: search.allProjects ? `Back to issues in ${projectKey}` : `Now showing ${projectKey} only`,
            icon: search.allProjects ? ('folder-outline' as const) : ('folder-multiple-outline' as const),
            onPress: () => search.setAllProjects(!search.allProjects),
          },
        ]
      : []),
    ...search.issues.map((issue) => ({
      key: issue.key,
      label: issue.summary,
      subtitle: [issue.key, issue.statusName, issue.subtasks?.length ? `${issue.subtasks.length} sub-tasks` : null]
        .filter(Boolean)
        .join(' · '),
      leading: issue.typeIconUrl ? (
        <View style={{ width: 40, alignItems: 'center' }}>
          <Image source={{ uri: issue.typeIconUrl, headers }} style={{ width: 18, height: 18 }} />
        </View>
      ) : undefined,
      icon: issue.typeIconUrl ? undefined : ('file-tree-outline' as const),
      selected: issue.key === currentParentKey,
      onPress: () => onPick(issue),
    })),
  ];

  return (
    <PickerSheet
      visible={visible}
      title={title}
      subtitle={`${issueKey} becomes a sub-task of the issue you pick.`}
      search={{
        placeholder: 'Search issues or type a key',
        onChange: search.setQuery,
        loading: search.loading,
        emptyText: search.error instanceof Error ? search.error.message : 'No issue that can hold sub-tasks matches.',
      }}
      items={items}
      onClose={onClose}
    />
  );
}
