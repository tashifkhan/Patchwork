import { router } from 'expo-router';
import { create } from 'zustand';

import { ApiError } from '@/api/error';
import type { SortStep, StepState } from '@/components/brain-dump/sort-progress-types';
import { useAiStagingStore } from '@/features/ai/ai-staging-store';
import { sortBrainDump } from '@/features/ai/generate-tasks';
import { taskListsQuery, taskQuery } from '@/features/tasks/queries';
import { collectAllTags } from '@/features/tasks/tags';
import { appIsOpen, runInBackground } from '@/lib/background-work';
import { haptics } from '@/lib/haptics';
import { notifyNow } from '@/lib/notifications';
import { queryClient } from '@/lib/query-client';
import { openFromSheet } from '@/lib/sheet-exit';
import { useBrainDumpStore } from '@/stores/brain-dump-store';
import { useSettingsStore } from '@/stores/settings-store';

import { countThoughts, mergeNotes, splitPage } from './lines';
import { BRAIN_DUMP_LIST, isBrainDumpList, saveRawDump } from './raw-dump';

/**
 * Sorting a brain dump, outside the screen that started it. Closing the
 * sheet leaves it running; the to-dos it finds are saved with the day's page
 * until they are reviewed, so they can't be lost on the way.
 */
interface SortRun {
  /** The day being sorted, or null. */
  day: string | null;
  thoughts: number;
  steps: SortStep[] | null;
  message: string | null;
  error: string | null;
  /** The brain dump sheet is open. */
  viewing: boolean;
  /** Finished while the sheet was closed. */
  unseen: boolean;
  /** When the sort started or finished. */
  at: number;
}

export const useSortRun = create<SortRun>(() => ({ day: null, thoughts: 0, steps: null, message: null, error: null, viewing: false, unseen: false, at: 0 }));
const { getState, setState } = useSortRun;

const watched = () => getState().viewing && appIsOpen();

const STEPS: SortStep[] = [
  {
    key: 'raw',
    label: `Saving the raw dump to ${BRAIN_DUMP_LIST}`,
    doneLabel: `Raw dump saved to ${BRAIN_DUMP_LIST}`,
    failedLabel: "Couldn't save the raw dump",
    short: { working: 'Saving dump', done: 'Dump saved', failed: 'Not saved' },
    state: 'working',
  },
  {
    key: 'ai',
    label: 'Finding to-dos and notes',
    doneLabel: 'To-dos and notes found',
    failedLabel: "Couldn't sort it",
    short: { working: 'Finding to-dos', done: 'To-dos found', failed: "Couldn't sort" },
    state: 'working',
  },
];

function mark(key: string, state: StepState) {
  setState(({ steps }) => ({ steps: steps?.map((step) => (step.key === key ? { ...step, state } : step)) ?? null }));
}

/** Sort what's new on a day's page. One at a time. */
export async function sortDay(day: string) {
  const page = useBrainDumpStore.getState().days[day];
  const { fresh, sorted } = splitPage(page);
  if (!fresh || getState().day) return;
  const sentText = page.text;
  const thoughts = countThoughts(fresh);
  setState({ day, thoughts, steps: STEPS, message: null, error: null, unseen: false, at: Date.now() });
  const info = { title: 'Brain dump', text: `Sorting ${thoughts} thought${thoughts === 1 ? '' : 's'}`, href: '/brain-dump' };

  let fallback: string | null = null;
  // The raw text is saved whatever the AI makes of it, word for word.
  const raw = runInBackground(info, async () => {
    const lists = await queryClient.ensureQueryData(taskListsQuery);
    await saveRawDump(day, sentText, pickList(lists.filter((list) => !list.is_deck && !isBrainDumpList(list))));
  }).then(
    () => {
      mark('raw', 'done');
      return null;
    },
    (cause: unknown) => {
      mark('raw', 'failed');
      return cause instanceof Error ? cause.message : 'Unknown error';
    }
  );

  try {
    const result = await runInBackground({ ...info, retry: true }, async () => {
      // A list that won't load shouldn't stop the sort: the review can pick one.
      const [allLists, snapshot] = await Promise.all([
        queryClient.ensureQueryData(taskListsQuery).catch(() => []),
        queryClient.ensureQueryData(taskQuery).catch(() => null),
      ]);
      const lists = allLists.filter((list) => !list.is_deck && !isBrainDumpList(list));
      fallback = pickList(lists);
      return sortBrainDump({ text: fresh, already_sorted: sorted, available_lists: lists, available_tags: collectAllTags(snapshot?.tasks ?? []) });
    });
    mark('ai', 'done');
    const current = useBrainDumpStore.getState().days[day];
    const found = result.tasks.map((task) => ({ ...task, list_id: task.list_id ?? fallback }));
    useBrainDumpStore.getState().markSorted(day, {
      note: mergeNotes(current?.note ?? null, result.note),
      taskCount: (current?.taskCount ?? 0) + found.length,
      sentText,
      drafts: [...(current?.drafts ?? []), ...found],
    });
    const rawError = await raw;
    if (appIsOpen()) haptics.success();
    // Let the checks land before the review screen covers them.
    if (watched()) await new Promise((resolve) => setTimeout(resolve, 650));
    setState({
      message: found.length ? null : `No to-dos in there. The note has it all${rawError ? '' : `, and the raw dump is in ${BRAIN_DUMP_LIST}`}.`,
      error: rawError ? `Your to-dos are fine, but the raw dump didn't save: ${rawError}` : null,
    });
    if (found.length && watched()) reviewDrafts(day);
    settled(found.length ? `${found.length} to-do${found.length === 1 ? '' : 's'} to review` : 'Sorted into a note');
  } catch (cause) {
    mark('ai', 'failed');
    const rawError = await raw;
    if (appIsOpen()) haptics.error();
    setState({
      error:
        (cause instanceof ApiError ? cause.message : 'Could not reach your AI model. Check AI import in Settings.') +
        (rawError ? '' : ` The raw dump is saved in ${BRAIN_DUMP_LIST}.`),
    });
    settled("Couldn't sort it. Open Patchwork to try again.");
  } finally {
    setState({ day: null, steps: null });
  }
}

function pickList(lists: { id: string }[]) {
  const { aiDefaultListId } = useSettingsStore.getState();
  return lists.find((list) => list.id === aiDefaultListId)?.id ?? lists[0]?.id ?? null;
}

function settled(body: string) {
  if (watched()) return;
  setState({ unseen: true, at: Date.now() });
  if (!appIsOpen()) void notifyNow({ title: 'Brain dump', body, href: '/brain-dump' });
}

/** Open the review for the to-dos a day's sort found. */
export function reviewDrafts(day: string) {
  const drafts = useBrainDumpStore.getState().days[day]?.drafts ?? [];
  if (!drafts.length) return;
  useAiStagingStore.getState().setStaged(drafts, day);
  openFromSheet('/ai-review');
}

/** Set by the brain dump sheet while it is open. */
export function setDumpViewing(viewing: boolean) {
  setState(viewing ? { viewing, unseen: false } : { viewing, message: null });
}

/** The sort as the assistant dock shows it. */
export function useDumpSort() {
  const { day, steps, thoughts, error, viewing, unseen, at } = useSortRun();
  const drafts = useBrainDumpStore((state) => (unseen ? Object.values(state.days).reduce((sum, entry) => sum + (entry.drafts?.length ?? 0), 0) : 0));
  const busy = day != null;
  const failed = !busy && !!error && !drafts;
  return {
    docked: !viewing && (busy || unseen),
    busy,
    failed,
    at,
    status: busy
      ? (steps?.find((step) => step.state === 'working')?.short.working ?? `Sorting ${thoughts}`)
      : failed
        ? "Couldn't sort"
        : drafts
          ? `${drafts} to-do${drafts === 1 ? '' : 's'} to review`
          : 'Sorted into a note',
    open: () => router.navigate('/brain-dump'),
    dismiss: () => setState({ unseen: false }),
  };
}
