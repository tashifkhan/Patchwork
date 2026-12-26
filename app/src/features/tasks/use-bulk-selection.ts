import { useState } from 'react';

import { ApiError } from '@/api/error';
import type { Task } from '@/api/types';
import { useBulkTaskAction, useUpdateTask } from '@/features/tasks/mutations';
import { pickTasks } from '@/features/tasks/tasks-view';

/** Multi-select on the Tasks screen: which to-dos are picked, and the actions that take all of them. */
export function useBulkSelection(allTasks: Task[], onProblem: (alert: { title: string; message: string }) => void) {
  const { mutateAsync: updateTask } = useUpdateTask();
  const { mutateAsync: bulk } = useBulkTaskAction();
  /** Ids of the chosen to-dos, or null when not selecting. */
  const [selection, setSelection] = useState<string[] | null>(null);
  const selectedTasks = pickTasks(allTasks, selection);

  const runBulk = (input: Parameters<typeof bulk>[0]) => {
    setSelection(null);
    if (input.tasks.length === 0) return;
    bulk(input)
      .then(({ failed, total }) => {
        if (failed) {
          onProblem({
            title: `${failed} of ${total} didn't go through`,
            message: 'Check your connection and try those again.',
          });
        }
      })
      .catch(() => onProblem({ title: 'Something went wrong', message: 'Please try again.' }));
  };

  /** Merge: the first pick keeps its title, the rest join its notes. */
  const mergeSelected = async () => {
    const [keep, ...rest] = selectedTasks;
    if (!keep || rest.length === 0) return;
    const lines = rest.map((task) => {
      const notes = task.markdown.trim();
      return notes ? `- ${task.title}\n${notes.replace(/^/gm, '  ')}` : `- ${task.title}`;
    });
    const markdown = [keep.markdown.trim(), lines.join('\n')].filter(Boolean).join('\n\n');
    const tags = [...new Set([...keep.tags, ...rest.flatMap((task) => task.tags)])];
    setSelection(null);
    try {
      await updateTask({
        taskId: keep.id,
        accountId: keep.account_id,
        patch: { markdown, tags, etag: keep.etag },
      });
      runBulk({ kind: 'delete', tasks: rest });
    } catch (error) {
      onProblem({
        title: 'Could not merge',
        message: error instanceof ApiError ? error.message : 'Please try again.',
      });
    }
  };

  return { selection, setSelection, selectedTasks, runBulk, mergeSelected };
}
