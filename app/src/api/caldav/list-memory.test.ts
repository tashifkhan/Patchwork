import { afterEach, beforeEach, expect, test } from 'bun:test';

import type { CalDavAccount } from '@/lib/credentials-types';
import { CalDavClient } from './client';
import { forgetListMemory } from './list-memory';

const account: CalDavAccount = {
  id: 'fixture',
  displayName: 'Test account',
  baseUrl: 'https://caldav.example.test',
  username: 'tester',
  appPassword: 'test-only',
  serverType: 'nextcloud',
};
const home = '/remote.php/dav/calendars/tester/';
const NS = 'xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/"';

/** A pretend server: each list has a tag and one to-do title. */
let lists: Record<string, { tag: string | null; name: string; title: string }>;
let requests: string[];
/** Runs while the server is answering, for changes that land mid-sync. */
let during: (request: string) => void | Promise<void>;
const realFetch = globalThis.fetch;

const answer = (body: string) => new Response(`<multistatus ${NS}>${body}</multistatus>`, { status: 207 });
const item = (href: string, props: string) =>
  `<response><href>${href}</href><propstat><prop>${props}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;
const ics = (title: string) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VTODO', 'UID:one', `SUMMARY:${title}`, 'END:VTODO', 'END:VCALENDAR'].join('\r\n');

beforeEach(() => {
  forgetListMemory();
  lists = { work: { tag: 'w1', name: 'Work', title: 'Report' }, home: { tag: 'h1', name: 'Home', title: 'Bins' } };
  requests = [];
  during = () => {};
  globalThis.fetch = (async (input, init) => {
    const path = new URL(String(input)).pathname;
    const request = `${init?.method} ${path.replace(home, '')}`;
    requests.push(request);
    if (init?.method === 'PROPFIND') {
      const body = Object.entries(lists).map(([id, list]) => item(
        `${home}${id}/`,
        `<displayname>${list.name}</displayname><resourcetype><c:calendar/></resourcetype>${list.tag ? `<cs:getctag>${list.tag}</cs:getctag>` : ''}`,
      )).join('');
      await during(request);
      return answer(body);
    }
    const id = path.replace(home, '').split('/')[0];
    if (init?.method === 'REPORT') {
      await during(request);
      return answer(item(`${home}${id}/one.ics`, `<getetag>"1"</getetag><c:calendar-data>${ics(lists[id].title)}</c:calendar-data>`));
    }
    if (init?.method === 'GET') return new Response(ics(lists[id].title), { headers: { etag: '"1"' } });
    return new Response('', { status: 204 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** One refresh, as the app does it: a new client each time. */
async function sync() {
  const client = new CalDavClient(account);
  const found = await client.listTaskCalendars();
  const tasks = await Promise.all(found.map((list) => client.listCalendarTasks(list)));
  return tasks.flat().map((task) => `${task.list_name}: ${task.title}`);
}

test('a refresh downloads only the lists whose tag moved', async () => {
  expect(await sync()).toEqual(['Work: Report', 'Home: Bins']);
  requests = [];
  expect(await sync()).toEqual(['Work: Report', 'Home: Bins']);
  expect(requests).toEqual(['PROPFIND ']);

  lists.home = { tag: 'h2', name: 'Home', title: 'Bins and glass' };
  requests = [];
  expect(await sync()).toEqual(['Work: Report', 'Home: Bins and glass']);
  expect(requests).toEqual(['PROPFIND ', 'REPORT home/']);
});

test('a server without tags is downloaded every time', async () => {
  lists = { work: { tag: null, name: 'Work', title: 'Report' } };
  await sync();
  lists.work.title = 'Changed';
  expect(await sync()).toEqual(['Work: Changed']);
});

test('a change that lands between the listing and the download is never lost', async () => {
  // The listing says w1, then the list changes before its to-dos are read.
  during = (request) => {
    if (request === 'PROPFIND ') lists.work = { tag: 'w2', name: 'Work', title: 'Second' };
  };
  expect(await sync()).toEqual(['Work: Second', 'Home: Bins']);
  // And again after the download: only the newer tag can say so.
  during = () => {};
  lists.work = { tag: 'w3', name: 'Work', title: 'Third' };
  expect(await sync()).toEqual(['Work: Third', 'Home: Bins']);
});

test('a renamed list shows its new name', async () => {
  await sync();
  lists.work.name = 'Office';
  expect(await sync()).toEqual(['Office: Report', 'Home: Bins']);
});

test('pull to refresh downloads everything', async () => {
  await sync();
  forgetListMemory();
  requests = [];
  await sync();
  expect(requests).toEqual(['PROPFIND ', 'REPORT work/', 'REPORT home/']);
});

test('two askers share one listing, but never one that began before a save', async () => {
  const client = new CalDavClient(account);
  await Promise.all([client.listTaskCalendars(), new CalDavClient(account).listTaskCalendars()]);
  expect(requests).toEqual(['PROPFIND ']);

  await sync();
  // A listing is on its way when a to-do is saved. The refresh after the save must ask again.
  let release = () => {};
  during = (request) => (request === 'PROPFIND ' ? new Promise((resolve) => { release = resolve; }) : undefined);
  const early = client.listTaskCalendars();
  await client.request('PUT', `${account.baseUrl}${home}work/one.ics`, { body: ics('Saved') });
  lists.work = { tag: 'w2', name: 'Work', title: 'Saved' };
  during = () => {};
  const refreshed = sync();
  await Bun.sleep(1);
  expect(await refreshed).toEqual(['Work: Saved', 'Home: Bins']);
  release();
  await early;
  // The late answer carried the old tag. The next refresh still ends up right.
  expect(await sync()).toEqual(['Work: Saved', 'Home: Bins']);
});

test('editing a known to-do does not list the calendars first', async () => {
  await sync();
  requests = [];
  const { list } = await new CalDavClient(account).fetchTaskByHref(`${account.baseUrl}${home}work/one.ics`);
  expect(list.name).toBe('Work');
  expect(requests).toEqual(['GET work/one.ics']);

  forgetListMemory();
  requests = [];
  await new CalDavClient(account).fetchTaskByHref(`${account.baseUrl}${home}work/one.ics`);
  expect(requests).toEqual(['PROPFIND ', 'GET work/one.ics']);
});

test('a second account on the same server keeps its own lists', async () => {
  await sync();
  requests = [];
  const other = new CalDavClient({ ...account, id: 'other' });
  await other.listCalendarTasks((await other.listTaskCalendars())[0]);
  expect(requests).toEqual(['PROPFIND ', 'REPORT work/']);
});
