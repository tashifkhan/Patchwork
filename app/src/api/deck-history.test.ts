import { expect, spyOn, test } from 'bun:test';

import * as credentials from '@/lib/credentials';
import { fetchDeckActivity, fetchDeckBoards, fetchDeckHistory } from './deck';

test('Deck history resolves server IDs on the selected account and keeps partial results', async () => {
  const accounts = spyOn(credentials, 'getAccounts').mockResolvedValue(['one', 'two'].map((id) => ({
    id, displayName: id, username: id, appPassword: 'test', serverType: 'nextcloud' as const, baseUrl: `https://${id}.example`,
  })));
  const original = globalThis.fetch;
  const reads: string[] = [];
  globalThis.fetch = (async (url: string) => {
    if (url.endsWith('/boards')) return Response.json([{ id: 7, title: 'Personal' }]);
    reads.push(url);
    if (url.endsWith('/archived')) return Response.json([{ cards: [{ id: 1, title: 'Old card' }] }]);
    if (url.endsWith('/deleted')) return new Response('', { status: 403 });
    return Response.json({ ocs: { data: [
      { object_type: 'deck_board', object_id: 7, subject: 'Renamed' },
      { object_type: 'deck_board', object_id: 8, subject: 'Other board' },
    ] } });
  }) as typeof fetch;
  try {
    const boards = await fetchDeckBoards();
    const id = boards.find((board) => board.account_id === 'two')!.id;
    const history = await fetchDeckHistory(id);
    expect(history.archived?.[0].cards?.[0].title).toBe('Old card');
    expect(history.deleted).toBeNull();
    expect((await fetchDeckActivity(id)).map((event) => event.subject)).toEqual(['Renamed']);
    expect(reads).toEqual([
      'https://two.example/index.php/apps/deck/api/v1.0/boards/7/stacks/archived',
      'https://two.example/index.php/apps/deck/7/cards/deleted',
      'https://two.example/ocs/v2.php/apps/activity/api/v2/activity?format=json&object_type=deck_board&object_id=7&limit=50',
    ]);
  } finally {
    globalThis.fetch = original;
    accounts.mockRestore();
  }
});
