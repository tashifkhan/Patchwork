import type { BucketKey } from '@/features/tasks/task-buckets';

/** Compact, JSON-serializable subset of Task used by widget extensions. */
export interface WidgetTask {
  id: string;
  uid: string;
  href?: string;
  title: string;
  due_at: string | null;
  list_name: string;
  account_name: string;
  bucket: BucketKey;
}

export interface TodayProps {
  generatedAt: number;
  tasks: WidgetTask[];
  totalToday: number;
  totalOverdue: number;
}

export interface UpcomingProps {
  generatedAt: number;
  overdue: WidgetTask[];
  today: WidgetTask[];
  tomorrow: WidgetTask[];
  upcoming: WidgetTask[];
}

export interface ListProps {
  generatedAt: number;
  listId: string | null;
  listName: string;
  tasks: WidgetTask[];
}

export interface LockProps {
  generatedAt: number;
  totalToday: number;
  totalOverdue: number;
  nextTitle: string | null;
  nextDueAt: string | null;
}

export interface WidgetBoardCard {
  id: string;
  title: string;
  /** Jira issue key, e.g. SCRUM-266. Null for Deck cards. */
  key: string | null;
  due: string | null;
  overdue: boolean;
  /** Jira issue type, e.g. Bug, Story, Task, Epic. */
  type?: string | null;
  /** Jira priority, e.g. Highest, High, Medium, Low. */
  priority?: string | null;
  /** Assignee initials, e.g. "TK". */
  assignee?: string | null;
  /** Jira: the issue's sprint (or "Backlog"), only when it differs from the board's sprint. */
  sprint?: string | null;
  /** Deep link that opens the card or issue in the app. */
  url: string;
}

export interface WidgetBoardColumn {
  id: string;
  title: string;
  /** Every card in the column, including ones cut from `cards`. */
  count: number;
  cards: WidgetBoardCard[];
}

export interface BoardsProps {
  generatedAt: number;
  /** `deck:<id>` or `jira:<id>@<login>`; null until a board has been opened. */
  boardRef: string | null;
  title: string;
  subtitle: string;
  source: 'deck' | 'jira' | null;
  /** Deep link that opens the board. */
  url: string;
  sprintName: string | null;
  /** Jira: "3 days left", "Ends today", "Starts Mon 17 Nov". */
  sprintTiming?: string | null;
  totalCards: number;
  columns: WidgetBoardColumn[];
  /**
   * Android only: the column picked with the widget's filter chips. The widget sets it
   * itself when a chip is tapped; app pushes leave it out, which shows the first column.
   */
  selectedColumn?: string | null;
}

/** One day in the Week widget's strip. */
export interface WidgetDay {
  /** Local `YYYY-MM-DD`. */
  key: string;
  /** Short weekday, e.g. "Mon", in the device language. */
  weekday: string;
  /** Day of the month. */
  day: number;
  /** Open to-dos due (or starting) that day. */
  count: number;
}

/** A to-do with a time on the Week widget's schedule. */
export interface WidgetScheduleItem {
  id: string;
  title: string;
  /** Local "9:30 AM" style labels, formatted on the app side. */
  start: string;
  end: string | null;
  list_name: string;
  href: string;
  overdue: boolean;
}

export interface WeekProps {
  generatedAt: number;
  /** Seven days starting today. */
  days: WidgetDay[];
  /** Today's to-dos with a time of day, in order. */
  schedule: WidgetScheduleItem[];
  /** Today's to-dos without a time. */
  anytime: WidgetTask[];
}

export interface FocusProps {
  generatedAt: number;
  phase: 'idle' | 'work' | 'break' | 'stopwatch';
  /** Countdown phases: epoch ms the phase ends. Null while paused or idle. */
  endsAt: number | null;
  /** Stopwatch: epoch ms it (virtually) started. */
  startedAt: number | null;
  /** True when a phase or stopwatch is paused. */
  paused: boolean;
  /** Length of the running countdown phase. */
  phaseMinutes: number;
  /** Work block length from settings, for the idle state. */
  workMinutes: number;
  taskTitle: string | null;
  todayMinutes: number;
  todaySessions: number;
  /** Consecutive days with focus time, ending today or yesterday. */
  streak: number;
  /** Minutes per day for the last seven days, oldest first; the last is today. */
  week: { key: string; weekday: string; minutes: number }[];
}

export interface ProgressProps {
  generatedAt: number;
  /** To-dos ticked off today. */
  doneToday: number;
  /** Still open and due today. */
  leftToday: number;
  overdue: number;
  /** Every open to-do. */
  open: number;
  /** The next few open to-dos for today, overdue first. */
  next: WidgetTask[];
}

export interface GlanceProps {
  generatedAt: number;
  totalToday: number;
  totalOverdue: number;
  /** The next to-do with a date, today or later. */
  /**
   * Left out, not null, when there's nothing: the native snapshot bridge rejects a null
   * where it expects an object.
   */
  next?: WidgetTask;
  /** Local "3:00 PM" or "Tomorrow" label for `next`. */
  nextLabel: string | null;
}
