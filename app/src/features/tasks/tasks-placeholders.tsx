import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { ApiError } from '@/api/error';
import { EmptyState } from '@/components/ui/empty-state';
import { TaskListSkeleton } from '@/features/tasks/task-skeleton';

export function isMissingCalDavAccountError(error: unknown) {
  if (!(error instanceof ApiError)) return false;
  return (
    error.status === 503 ||
    /no caldav accounts|not configured|no account/i.test(error.message)
  );
}

const STARTUP_SKELETON_MS = 600;

/** Shown only for the first moments of a launch; the copy on this device replaces it. */
export function StartupTaskSkeleton() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), STARTUP_SKELETON_MS);
    return () => clearTimeout(timer);
  }, []);
  return visible ? <TaskListSkeleton /> : null;
}

export function TasksEmptyState({
  error,
  onRetry,
  onConnect,
  onAdd,
}: {
  error: unknown;
  onRetry: () => void;
  onConnect: () => void;
  onAdd: () => void;
}) {
  if (error) {
    const message =
      error instanceof ApiError ? error.message : 'Could not load tasks.';
    const needsAccount = isMissingCalDavAccountError(error);

    if (needsAccount) {
      return (
        <EmptyState
          icon="cloud-outline"
          title="Connect a CalDAV account"
          subtitle="Patchwork syncs tasks from Nextcloud, iCloud, or any CalDAV server. Add an account to get started."
          actions={[
            { label: 'Connect account', onPress: onConnect, variant: 'filled' },
            { label: 'Retry', onPress: onRetry, variant: 'tonal' },
          ]}
        />
      );
    }

    return (
      <EmptyState
        icon="cloud-alert-outline"
        title="Couldn't load tasks"
        subtitle={message}
        actions={[
          { label: 'Retry', onPress: onRetry, variant: 'filled' },
          { label: 'Connect account', onPress: onConnect, variant: 'tonal' },
        ]}
      />
    );
  }

  return (
    <EmptyState
      icon="checkbox-marked-circle-outline"
      title="No tasks yet"
      subtitle={
        Platform.OS === 'web'
          ? 'Create a task to fill this list.'
          : 'Tap + to add your first task, or pull down to refresh.'
      }
      actions={
        Platform.OS !== 'web'
          ? [{ label: 'Add task', onPress: onAdd, variant: 'filled' }]
          : undefined
      }
    />
  );
}
