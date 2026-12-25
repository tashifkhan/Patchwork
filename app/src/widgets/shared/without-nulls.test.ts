import { describe, expect, test } from 'bun:test';

import { withoutNulls } from './without-nulls';

describe('withoutNulls', () => {
  test('drops null keys at every depth and keeps the rest', () => {
    expect(withoutNulls({ listId: null, name: 'A', tasks: [{ id: '1', due_at: null }], n: 0, ok: false })).toEqual({
      name: 'A',
      tasks: [{ id: '1' }],
      n: 0,
      ok: false,
    });
  });

  test('drops undefined fields too', () => {
    expect(Object.keys(withoutNulls({ a: undefined, b: 1 }))).toEqual(['b']);
  });
});
