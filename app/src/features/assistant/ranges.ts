/**
 * Date ranges the look-up tools accept, in the user's local time:
 * "overdue", "today", "tomorrow", "yesterday", "this week", "next week",
 * "this month", "next 7 days", "last 7 days", "YYYY-MM-DD" and
 * "YYYY-MM-DD..YYYY-MM-DD". `to` is exclusive.
 */
export interface DayRange {
  from: Date | null;
  to: Date;
  label: string;
}

export const RANGE_HINT =
  '"overdue", "today", "tomorrow", "yesterday", "last week", "last month", "last year", "this week", "next week", "this month", "next 7 days", "last 7 days", "YYYY-MM-DD" or "YYYY-MM-DD..YYYY-MM-DD"';

const DAY = 86_400_000;

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function parseDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Monday-based week start unless the user starts weeks on Sunday. */
function weekStart(date: Date, mondayFirst: boolean) {
  const day = startOfDay(date);
  const offset = mondayFirst ? (day.getDay() + 6) % 7 : day.getDay();
  return addDays(day, -offset);
}

export function readRange(value: unknown, now: Date = new Date(), mondayFirst = true): DayRange | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim().toLowerCase();
  const today = startOfDay(now);
  switch (raw) {
    case 'overdue':
      return { from: null, to: now, label: 'overdue' };
    case 'today':
      return { from: today, to: addDays(today, 1), label: 'today' };
    case 'tomorrow':
      return { from: addDays(today, 1), to: addDays(today, 2), label: 'tomorrow' };
    case 'yesterday':
      return { from: addDays(today, -1), to: today, label: 'yesterday' };
    case 'last week': {
      const to = weekStart(now, mondayFirst);
      return { from: addDays(to, -7), to, label: raw };
    }
    case 'last month':
      return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1), label: raw };
    case 'last year':
      return { from: new Date(now.getFullYear() - 1, 0, 1), to: new Date(now.getFullYear(), 0, 1), label: raw };
    case 'this week': {
      const start = weekStart(now, mondayFirst);
      return { from: start, to: addDays(start, 7), label: 'this week' };
    }
    case 'next week': {
      const start = addDays(weekStart(now, mondayFirst), 7);
      return { from: start, to: addDays(start, 7), label: 'next week' };
    }
    case 'this month':
      return { from: new Date(today.getFullYear(), today.getMonth(), 1), to: new Date(today.getFullYear(), today.getMonth() + 1, 1), label: 'this month' };
    case 'next 7 days':
      return { from: today, to: addDays(today, 7), label: 'the next 7 days' };
    case 'last 7 days':
      return { from: addDays(today, -7), to: addDays(today, 1), label: 'the last 7 days' };
  }
  const span = raw.split('..');
  if (span.length === 2) {
    const from = parseDay(span[0]);
    const to = parseDay(span[1]);
    if (from && to && to >= from) return { from, to: addDays(to, 1), label: `${span[0]} to ${span[1]}` };
    return null;
  }
  const day = parseDay(raw);
  return day ? { from: day, to: addDays(day, 1), label: raw } : null;
}

export function inRange(date: Date, range: DayRange): boolean {
  return (range.from == null || date >= range.from) && date < range.to;
}

/** Whole days covered, for capping calendar reads. */
export function rangeDays(range: DayRange): number {
  return range.from ? Math.round((range.to.getTime() - range.from.getTime()) / DAY) : Infinity;
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

/** "2026-12-22" or "2026-12-22 14:30" in local time; end-of-day times read as the bare day. */
export function stamp(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  if (date.getHours() === 23 && date.getMinutes() === 59) return day;
  if (date.getHours() === 0 && date.getMinutes() === 0) return day;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Local time only, "14:30". */
export function clock(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
