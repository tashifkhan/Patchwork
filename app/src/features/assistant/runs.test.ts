import { beforeEach, expect, mock, test } from 'bun:test';

import type { AssistantAdapter, StagedBase } from './types';

const disk = new Map<string, string>();
const notified: { body: string; href: string }[] = [];
let open = true;

mock.module('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => disk.get(key) ?? null,
    setItem: async (key: string, value: string) => void disk.set(key, value),
    removeItem: async (key: string) => void disk.delete(key),
    multiSet: async (pairs: [string, string][]) => pairs.forEach(([key, value]) => disk.set(key, value)),
    multiRemove: async (keys: string[]) => keys.forEach((key) => disk.delete(key)),
  },
}));
mock.module('@/lib/background-work', () => ({
  appIsOpen: () => open,
  runInBackground: (_info: unknown, work: (say: () => void) => Promise<unknown>) => work(() => {}),
}));
mock.module('@/lib/haptics', () => ({ haptics: { success() {}, error() {} } }));
mock.module('@/lib/notifications', () => ({ notifyNow: async (content: { body: string; href: string }) => void notified.push(content) }));

const runs = await import('./runs');
const { loadIndex, readConversation } = await import('./history');
const { ask, applyPlan, useAssistantStore } = runs;
const chat = (id: string) => useAssistantStore.getState().conversations[id];
/** Let queued writes land. */
const saved = () => loadIndex();

type Entry = StagedBase & { name: string };
const entry = (name: string): Entry => ({ id: name, name, enabled: true, status: 'idle' });

function adapter(change: Partial<AssistantAdapter<Entry>> = {}): AssistantAdapter<Entry> {
  return {
    key: 'todos',
    scope: 'todos',
    title: 'Assistant',
    subtitle: 'To-dos',
    href: '/assistant',
    chip: { icon: 'check', label: '' },
    greeting: '',
    heading: '',
    intro: '',
    suggestions: [],
    placeholder: '',
    talkLabel: '',
    thinking: 'Reading…',
    target: 'your to-dos',
    ask: async () => ({ transcript: 'x', reply: 'Here.', actions: [entry('a'), entry('b')], dropped: [], lookups: [] }),
    apply: async (item) => ({ result: `did ${item.name}` }),
    afterApply() {},
    describe: (item) => ({ icon: 'pencil', title: item.name }),
    deletes: () => null,
    opensOnly: () => false,
    canOpen: () => false,
    open() {},
    reviewLabel: () => '',
    attachOptions: () => [],
    describeAttachment: () => null,
    ...change,
  };
}
const words = (text: string) => ({ request: { text }, attached: [], instructions: '' });

beforeEach(async () => {
  await saved();
  disk.clear();
  notified.length = 0;
  open = true;
  useAssistantStore.setState({ conversations: {}, active: {}, viewing: null, history: null });
});

test('a run finishes after its screen closes, and waits to be seen', async () => {
  let answer = () => {};
  const gate = new Promise<void>((resolve) => (answer = resolve));
  const running = ask(
    adapter({
      ask: async ({ onLookup }) => {
        onLookup({ call: { tool: 'find_todos', args: { query: 'milk' } }, result: 'secret rows' });
        await gate;
        return { transcript: 'x', reply: 'Here.', actions: [entry('a')], dropped: [], lookups: [{ call: { tool: 'find_todos', args: {} }, result: 'secret rows' }] };
      },
    }),
    'c1',
    words('buy milk')
  );
  runs.setViewing('c1');
  runs.setViewing(null);
  runs.leaveChat('todos');
  expect(chat('c1').phase).toBe('thinking');
  expect(chat('c1').live).toHaveLength(1);
  // The question is on disk before the answer is.
  await saved();
  expect((await readConversation('c1'))?.turns[0]).toMatchObject({ request: 'buy milk', unfinished: true });

  answer();
  await running;
  expect(chat('c1')).toMatchObject({ phase: 'idle', unseen: true, sent: null });
  expect(useAssistantStore.getState().active.todos).toBe('c1');
  expect(notified).toEqual([]);

  await saved();
  const back = await readConversation('c1');
  expect(back?.turns).toHaveLength(1);
  expect(back?.turns[0].changes).toEqual([{ icon: 'pencil', title: 'a', status: 'waiting' }]);
  // Look-up results stay out of the history.
  expect([...disk.values()].join()).not.toContain('secret rows');
});

test('it notifies only when the app is closed', async () => {
  open = false;
  await ask(adapter(), 'c1', words('hi'));
  expect(notified.map(({ body, href }) => [body, href])).toEqual([['2 changes to review', '/assistant']]);
});

test('stopping gives the words back and leaves no history', async () => {
  const running = ask(
    adapter({ ask: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) }),
    'c1',
    words('never mind')
  );
  runs.stop('c1');
  await running;
  expect(chat('c1')).toMatchObject({ phase: 'idle', error: null, unseen: false });
  expect(chat('c1').returned?.request).toEqual({ text: 'never mind' });
  expect(await saved()).toEqual([]);
});

test('a failure keeps its message and the request', async () => {
  await ask(adapter({ ask: async () => Promise.reject(new Error('No model')) }), 'c1', words('hi'));
  expect(chat('c1')).toMatchObject({ error: 'No model', unseen: true, phase: 'idle' });
  expect(chat('c1').returned?.request).toEqual({ text: 'hi' });
});

test('applying records each outcome, and a follow-up keeps the record', async () => {
  const it = adapter({
    apply: async (item) => {
      if (item.name === 'b') throw new Error('Gone');
      return { result: 'Added' };
    },
  });
  await ask(it, 'c1', words('go'));
  await applyPlan(it, 'c1');
  expect(chat('c1').staged.map(({ status, result }) => [status, result])).toEqual([
    ['done', 'Added'],
    ['failed', 'Gone'],
  ]);
  const [summary] = await saved();
  expect(summary).toMatchObject({ applied: 1, failed: 1, waiting: 0, request: 'go' });

  let current: unknown;
  await ask(adapter({ ask: async (input) => ((current = input.current), { transcript: 'x', reply: 'Ok.', actions: [], dropped: [], lookups: [] }) }), 'c1', words('thanks'));
  // The applied plan isn't sent again as a draft, and stays with its own turn.
  expect(current).toEqual([]);
  expect(chat('c1').turns.map((turn) => turn.changes?.length ?? 0)).toEqual([2, 0]);
});

test('a follow-up edits a plan that is still waiting', async () => {
  await ask(adapter(), 'c1', words('go'));
  let current: Entry[] = [];
  await ask(adapter({ ask: async (input) => ((current = input.current), { transcript: 'x', reply: 'Ok.', actions: [entry('c')], dropped: [], lookups: [] }) }), 'c1', words('change it'));
  expect(current.map(({ name }) => name)).toEqual(['a', 'b']);
  expect(chat('c1').staged.map(({ id }) => id)).toEqual(['c']);
});

test('two chats run at once, and history opens and deletes by conversation', async () => {
  await Promise.all([ask(adapter(), 'c1', words('one')), ask(adapter({ key: 'board:jira:1@me', scope: 'jira' }), 'c2', words('two'))]);
  expect((await saved()).map(({ id }) => id).sort()).toEqual(['c1', 'c2']);

  useAssistantStore.setState({ conversations: {}, active: {} });
  expect(await runs.openChat({ id: 'c2', key: 'board:jira:1@me' })).toBe(true);
  expect(chat('c2').turns[0].request).toBe('two');
  // A plan read back from disk is a record. It can't be applied to data that has moved on.
  expect(chat('c2').staged).toEqual([]);

  await runs.forget((item) => item.scope === 'jira');
  expect(chat('c2')).toBeUndefined();
  expect((await saved()).map(({ id }) => id)).toEqual(['c1']);
  expect(await runs.openChat({ id: 'c2', key: 'board:jira:1@me' })).toBe(false);
});

test('deleting a running conversation does not bring it back', async () => {
  const running = ask(
    adapter({ ask: ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) }),
    'c1',
    words('hi')
  );
  await runs.forget(() => true);
  await running;
  expect(await saved()).toEqual([]);
  expect(chat('c1')).toBeUndefined();
});
