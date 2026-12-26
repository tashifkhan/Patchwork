import type { Task, TaskList } from '@/api/types';

/**
 * What each account's server last told us, kept while the app is running, so a
 * refresh only downloads the lists that changed.
 *
 * A server gives every list a tag (`getctag`) and changes it whenever anything in
 * the list changes. The tag is read before the to-dos, so a change that lands in
 * between leaves newer to-dos under an older tag. That costs one extra download
 * next time. It can never hide a change.
 */
interface AccountMemory {
  /** The last listing, for finding a to-do's list without asking again. */
  lists: TaskList[];
  reports: Map<string, { tag: string; name: string; zone: string; tasks: Task[] }>;
  listing: Promise<TaskList[]> | null;
}

const accounts = new Map<string, AccountMemory>();
/** Each list's tag, held by the listing it came in, so a slow answer can't replace a newer one's. */
const tags = new WeakMap<TaskList, string>();

function memory(key: string) {
  let found = accounts.get(key);
  if (!found) {
    found = { lists: [], reports: new Map(), listing: null };
    accounts.set(key, found);
  }
  return found;
}

/** To-dos without their own time zone are read in the phone's, so a trip abroad has to parse them again. */
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Two screens asking for an account's lists at the same moment share one request. */
export function shareListing(key: string, fetchLists: () => Promise<TaskList[]>) {
  const account = memory(key);
  if (account.listing) return account.listing;
  const listing = fetchLists().finally(() => {
    if (account.listing === listing) account.listing = null;
  });
  account.listing = listing;
  return listing;
}

/** Call around every write: a listing that began before it carries tags from before it. */
export function dropListing(key: string) {
  const account = accounts.get(key);
  if (account) account.listing = null;
}

export function rememberTag(list: TaskList, tag: string | null) {
  if (tag) tags.set(list, tag);
}

export function rememberLists(key: string, lists: TaskList[]) {
  const account = memory(key);
  account.lists = lists;
  const hrefs = new Set(lists.map((list) => list.href));
  for (const href of account.reports.keys()) if (!hrefs.has(href)) account.reports.delete(href);
}

export function knownListFor(key: string, taskHref: string) {
  return accounts.get(key)?.lists.find((list) => taskHref.startsWith(list.href));
}

/** The same array each time while the list hasn't changed, or undefined when it has to be downloaded. */
export function unchangedTasks(key: string, list: TaskList) {
  const report = accounts.get(key)?.reports.get(list.href);
  if (!report || report.tag !== tags.get(list)) return undefined;
  return report.name === list.name && report.zone === deviceZone() ? report.tasks : undefined;
}

export function rememberTasks(key: string, list: TaskList, tasks: Task[]) {
  const { reports } = memory(key);
  const tag = tags.get(list);
  if (tag) reports.set(list.href, { tag, name: list.name, zone: deviceZone(), tasks });
  else reports.delete(list.href);
}

/** Download everything next time. Pull to refresh uses it, as does clearing an account. */
export function forgetListMemory() {
  accounts.clear();
}
