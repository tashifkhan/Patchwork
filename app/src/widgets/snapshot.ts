import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { taskLink, taskRef, type Task } from '@/features/tasks/model';
import { bucketOf, byManualOrder, flattenTasks } from '@/features/tasks/task-buckets';
import type { TaskList } from '@/api/types';
import { queryClient, queryKeys } from '@/lib/query-client';
import { LAST_LIST_STORAGE_KEY } from '@/stores/ui-store';

import { setAssistantSnapshot } from '../../modules/patchwork-shortcuts/src';

import { isDateOnly, parseDate } from '@/lib/format';
import { dayKey } from '@/stores/pomodoro-store';

import { withoutNulls } from './shared/without-nulls';

import CaptureWidget from './CaptureWidget';
import GlanceWidget from './GlanceWidget';
import ListWidget from './ListWidget';
import LockWidget from './LockWidget';
import ProgressWidget from './ProgressWidget';
import TodayWidget from './TodayWidget';
import UpcomingWidget from './UpcomingWidget';
import WeekWidget from './WeekWidget';
import type {
  GlanceProps,
  ListProps,
  LockProps,
  ProgressProps,
  TodayProps,
  UpcomingProps,
  WeekProps,
  WidgetScheduleItem,
  WidgetTask,
} from './shared/types';

const BUCKET_CAP = 20;

const isIOS = Platform.OS === 'ios';
const isAndroid = Platform.OS === 'android';

function toWidgetTask(task: Task): WidgetTask {
  return {
    id: task.id,
    uid: task.uid,
    href: `patchwork://${taskLink(taskRef(task))}`,
    title: task.title,
    due_at: task.due_at,
    list_name: task.list_name,
    account_name: task.account_name ?? '',
    bucket: bucketOf(task),
  };
}

function startOfTomorrow(now = new Date()): Date {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next;
}

function pickNext(active: Task[]): Task | undefined {
  return active
    .filter((task) => task.due_at)
    .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''))[0];
}

export interface SnapshotInputs {
  tasks: Task[];
  lastListId: string | null;
  now?: Date;
}

const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const timeShort = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** True when a date string carries a time of day (not a date-only or midnight value). */
function hasTime(value: string | null | undefined): boolean {
  return !!value && !isDateOnly(value) && !/T00:00:00/.test(value);
}

/** The day a to-do sits on in the calendar: its block start, else its due date. */
function anchorDate(task: Task): Date | null {
  return parseDate(task.start_at ?? task.due_at);
}

function buildWeek(active: Task[], overdue: WidgetTask[], today: WidgetTask[], now: Date): WeekProps {
  const counts = new Map<string, number>();
  for (const task of active) {
    const at = anchorDate(task);
    if (at) counts.set(dayKey(at), (counts.get(dayKey(at)) ?? 0) + 1);
  }
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const key = dayKey(date);
    return { key, weekday: weekdayShort.format(date), day: date.getDate(), count: counts.get(key) ?? 0 };
  });
  const todayKey = days[0].key;
  const timed = active
    .filter((task) => {
      const at = anchorDate(task);
      return at && dayKey(at) === todayKey && hasTime(task.start_at ?? task.due_at);
    })
    .sort((a, b) => (anchorDate(a)?.getTime() ?? 0) - (anchorDate(b)?.getTime() ?? 0));
  const schedule: WidgetScheduleItem[] = timed.slice(0, BUCKET_CAP).map((task) => {
    const start = anchorDate(task)!;
    const end = task.start_at ? parseDate(task.due_at) : null;
    return {
      id: task.id,
      title: task.title,
      start: timeShort.format(start),
      end: end ? timeShort.format(end) : null,
      list_name: task.list_name,
      href: `patchwork://${taskLink(taskRef(task))}`,
      overdue: (end ?? start).getTime() < now.getTime(),
    };
  });
  const timedIds = new Set(timed.map((task) => task.id));
  const anytime = [...overdue, ...today].filter((task) => !timedIds.has(task.id)).slice(0, BUCKET_CAP);
  return { generatedAt: now.getTime(), days, schedule, anytime };
}

function buildProgress(all: Task[], overdue: WidgetTask[], today: WidgetTask[], openCount: number, now: Date): ProgressProps {
  const todayKey = dayKey(now);
  // There's no completion timestamp, so a completed to-do last changed today counts as done today.
  const doneToday = all.filter((task) => {
    if (!task.completed) return false;
    const changed = parseDate(task.updated_at);
    return changed != null && dayKey(changed) === todayKey;
  }).length;
  return {
    generatedAt: now.getTime(),
    doneToday,
    leftToday: today.length,
    overdue: overdue.length,
    open: openCount,
    next: [...overdue, ...today].slice(0, 6),
  };
}

function buildGlance(active: Task[], overdue: WidgetTask[], today: WidgetTask[], now: Date): GlanceProps {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const upcoming = active
    .filter((task) => {
      const at = anchorDate(task);
      return at && at.getTime() >= startOfToday;
    })
    .sort((a, b) => (anchorDate(a)?.getTime() ?? 0) - (anchorDate(b)?.getTime() ?? 0));
  // Prefer the next timed to-do still ahead today, then anything later.
  const next =
    upcoming.find((task) => hasTime(task.start_at ?? task.due_at) && anchorDate(task)!.getTime() >= now.getTime()) ??
    upcoming.find((task) => dayKey(anchorDate(task)!) !== dayKey(now)) ??
    upcoming[0];
  let nextLabel: string | null = null;
  if (next) {
    const at = anchorDate(next)!;
    const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - startOfToday) / 86_400_000);
    const time = hasTime(next.start_at ?? next.due_at) ? timeShort.format(at) : null;
    if (days === 0) nextLabel = time ?? 'Today';
    else if (days === 1) nextLabel = time ? `Tomorrow, ${time}` : 'Tomorrow';
    else if (days < 7) nextLabel = time ? `${weekdayShort.format(at)}, ${time}` : weekdayShort.format(at);
    else nextLabel = at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return {
    generatedAt: now.getTime(),
    totalToday: today.length,
    totalOverdue: overdue.length,
    ...(next ? { next: toWidgetTask(next) } : {}),
    nextLabel,
  };
}

export function buildSnapshots(inputs: SnapshotInputs): {
  today: TodayProps;
  upcoming: UpcomingProps;
  list: ListProps;
  lock: LockProps;
  week: WeekProps;
  progress: ProgressProps;
  glance: GlanceProps;
} {
  const now = inputs.now ?? new Date();
  const generatedAt = now.getTime();
  const all = flattenTasks(inputs.tasks);
  const active = all.filter((task) => !task.completed).sort(byManualOrder);

  const overdue = active.filter((t) => bucketOf(t, now) === 'overdue').map(toWidgetTask).slice(0, BUCKET_CAP);
  const today = active.filter((t) => bucketOf(t, now) === 'today').map(toWidgetTask).slice(0, BUCKET_CAP);
  const tomorrow = active.filter((t) => bucketOf(t, now) === 'tomorrow').map(toWidgetTask).slice(0, BUCKET_CAP);
  const upcoming = active.filter((t) => bucketOf(t, now) === 'upcoming').map(toWidgetTask).slice(0, BUCKET_CAP);

  const next = pickNext(active);

  const list = active
    .filter((t) => (inputs.lastListId ? t.list_id === inputs.lastListId : false))
    .map(toWidgetTask)
    .slice(0, BUCKET_CAP);
  const listName = active.find((t) => t.list_id === inputs.lastListId)?.list_name ?? '';

  return {
    today: {
      generatedAt,
      tasks: [...overdue, ...today],
      totalToday: today.length,
      totalOverdue: overdue.length,
    },
    upcoming: { generatedAt, overdue, today, tomorrow, upcoming },
    list: {
      generatedAt,
      listId: inputs.lastListId,
      listName,
      tasks: list,
    },
    lock: {
      generatedAt,
      totalToday: today.length,
      totalOverdue: overdue.length,
      nextTitle: next?.title ?? null,
      nextDueAt: next?.due_at ?? null,
    },
    week: buildWeek(active, overdue, today, now),
    progress: buildProgress(all, overdue, today, active.length, now),
    glance: buildGlance(active, overdue, today, now),
  };
}

/** Kotlin's `Instant.parse` wants a full UTC timestamp. */
function isoInstant(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function pushAssistantSnapshot(tasks: Task[], today: TodayProps) {
  const cachedLists = queryClient.getQueryData<TaskList[]>(queryKeys.taskLists);
  const lists = new Map<string, { name: string; account: string }>();
  for (const list of cachedLists ?? []) {
    if (!list.is_deck) lists.set(list.id, { name: list.name, account: list.account_name ?? '' });
  }
  for (const task of flattenTasks(tasks)) {
    if (!lists.has(task.list_id)) lists.set(task.list_id, { name: task.list_name, account: task.account_name ?? '' });
  }
  setAssistantSnapshot({
    generatedAt: today.generatedAt,
    dueTodayCount: today.totalToday,
    overdueCount: today.totalOverdue,
    today: today.tasks.map((task) => ({
      title: task.title,
      list: task.list_name,
      dueAt: isoInstant(task.due_at),
      overdue: task.bucket === 'overdue',
    })),
    lists: [...lists.values()],
  });
}

/** What each Android widget last drew, without the time it was made. */
const lastPushed = new Map<string, string>();

/** Push fresh props to every widget kind. No-op on web. */
export async function pushAllWidgets(tasks: Task[]): Promise<void> {
  if (!isIOS && !isAndroid) return;
  const lastListId = await AsyncStorage.getItem(LAST_LIST_STORAGE_KEY).catch(() => null);
  const snaps = buildSnapshots({ tasks, lastListId });

  // On Android these resolve to the *.android.tsx Jetpack Compose widgets. Each push
  // stands alone, so one widget the native side rejects doesn't freeze the others.
  // On Android a push blocks on a disk write, so one that would draw the same thing is
  // skipped. The day counts too: the widgets say "Tomorrow" or "2d late" as they draw. iOS always gets it, because its timelines carry the change at midnight.
  const push = (name: string, update: () => void, props?: object) => {
    const content = isAndroid ? JSON.stringify([new Date().toDateString(), { ...props, generatedAt: 0 }]) : null;
    if (content && lastPushed.get(name) === content) return;
    try {
      update();
      if (content) lastPushed.set(name, content);
    } catch (error) {
      console.warn(`${name} widget push failed`, error);
    }
  };
  push('Today', () => TodayWidget.updateSnapshot(withoutNulls(snaps.today)), snaps.today);
  push('Upcoming', () => UpcomingWidget.updateSnapshot(withoutNulls(snaps.upcoming)), snaps.upcoming);
  push('List', () => ListWidget.updateSnapshot(withoutNulls(snaps.list)), snaps.list);
  push('Week', () => WeekWidget.updateSnapshot(withoutNulls(snaps.week)), snaps.week);
  push('Progress', () => ProgressWidget.updateSnapshot(withoutNulls(snaps.progress)), snaps.progress);
  push('Next up', () => GlanceWidget.updateSnapshot(withoutNulls(snaps.glance)), snaps.glance);
  // Quick add has no data, but a push is what stores its layout and redraws it.
  push('Quick add', () => CaptureWidget.updateSnapshot({}));

  // Android AppFunctions (Gemini) answer "what's due today" from this copy,
  // since the tasks themselves only exist on the JS side.
  if (isAndroid) pushAssistantSnapshot(tasks, snaps.today);

  // Lock Screen widgets and timelines exist only on iOS.
  if (isIOS) {
    LockWidget.updateSnapshot(snaps.lock);

    // Schedule bucket rollover at next midnight so the widget recomputes Today/Tomorrow on its own.
    const rollover = startOfTomorrow();
    const rolloverSnaps = buildSnapshots({ tasks, lastListId, now: rollover });
    TodayWidget.updateTimeline([
      { date: new Date(), props: snaps.today },
      { date: rollover, props: rolloverSnaps.today },
    ]);
    UpcomingWidget.updateTimeline([
      { date: new Date(), props: snaps.upcoming },
      { date: rollover, props: rolloverSnaps.upcoming },
    ]);
    WeekWidget.updateTimeline([
      { date: new Date(), props: snaps.week },
      { date: rollover, props: rolloverSnaps.week },
    ]);
    ProgressWidget.updateTimeline([
      { date: new Date(), props: snaps.progress },
      { date: rollover, props: rolloverSnaps.progress },
    ]);
    GlanceWidget.updateTimeline([
      { date: new Date(), props: snaps.glance },
      { date: rollover, props: rolloverSnaps.glance },
    ]);
  }
}
