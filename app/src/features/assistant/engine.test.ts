import { describe, expect, it } from 'bun:test';

import { MAX_ROUNDS, buildAssistantPrompt, clip, parseEnvelope, runAssistantLoop, type AssistantDomain } from './engine';
import { readRange } from './ranges';

const domain: AssistantDomain<{ items: string[] }> = {
  role: 'a test assistant',
  map: (env) => `${env.items.length} items`,
  tools: [
    { name: 'find', args: 'query: string', about: 'finds items', run: (args, env) => env.items.filter((item) => item.includes(String(args.query))).join('\n') || '(none)' },
    { name: 'boom', args: '', about: 'always fails', run: () => { throw new Error('nope'); } },
  ],
  actions: '    {"type": "noop"}',
  rules: '- Be brief.',
};
const env = { items: ['milk', 'bread', 'oat milk'] };

describe('assistant engine', () => {
  it('runs look-ups, then asks again with their results', async () => {
    const prompts: string[] = [];
    const replies = [
      JSON.stringify({ transcript: 'x', lookups: [{ tool: 'find', args: { query: 'milk' } }, { tool: 'boom', args: {} }, { tool: 'nope' }], reply: '', actions: [] }),
      JSON.stringify({ transcript: 'x', reply: 'Two milks.', actions: [{ type: 'noop' }] }),
    ];
    const seen: string[] = [];
    const result = await runAssistantLoop({
      domain,
      env,
      timeContext: 'now',
      request: { text: 'which milk?' },
      attached: [],
      history: [],
      current: [],
      generate: async (prompt, round) => {
        prompts.push(prompt);
        return replies[round];
      },
      onLookup: (record) => seen.push(record.call.tool),
    });
    expect(result.reply).toBe('Two milks.');
    expect(result.actions).toEqual([{ type: 'noop' }]);
    expect(seen).toEqual(['find', 'boom', 'nope']);
    expect(result.lookups[0].result).toBe('milk\noat milk');
    expect(result.lookups[1].result).toBe('Failed: nope');
    expect(result.lookups[2].result).toBe('No tool called "nope".');
    // The second prompt carries the results; the first doesn't.
    expect(prompts[0]).not.toContain('Look-ups you already ran');
    expect(prompts[1]).toContain('oat milk');
  });

  it('stops looking up after the last round and tells the model to answer', async () => {
    const prompts: string[] = [];
    const result = await runAssistantLoop({
      domain,
      env,
      timeContext: 'now',
      request: { text: 'loop forever' },
      attached: [],
      history: [],
      current: [],
      generate: async (prompt) => {
        prompts.push(prompt);
        return JSON.stringify({ transcript: 'x', lookups: [{ tool: 'find', args: { query: 'a' } }], reply: '', actions: [] });
      },
    });
    expect(prompts.length).toBe(MAX_ROUNDS + 1);
    expect(prompts.at(-1)).toContain('You have no look-ups left');
    expect(prompts.at(-1)).not.toContain('Look-up tools');
    expect(result.reply).toBe('');
  });

  it('sends a voice note once, then its transcript as text', async () => {
    const prompts: string[] = [];
    const replies = [
      JSON.stringify({ transcript: 'buy milk', lookups: [{ tool: 'find', args: { query: 'milk' } }], reply: '', actions: [] }),
      JSON.stringify({ transcript: 'buy milk', reply: 'Done.', actions: [] }),
    ];
    const result = await runAssistantLoop({
      domain, env, timeContext: 'now', request: { voice: true }, attached: [], history: [], current: [],
      generate: async (prompt, round) => {
        prompts.push(prompt);
        return replies[round];
      },
    });
    expect(result.transcript).toBe('buy milk');
    expect(prompts[0]).toContain('spoke (the attached voice note)');
    expect(prompts[1]).toContain('<<<\nbuy milk\n>>>');
  });

  it('gives up when the voice note has no speech', async () => {
    const result = await runAssistantLoop({
      domain, env, timeContext: 'now', request: { voice: true }, attached: [], history: [], current: [],
      generate: async () => JSON.stringify({ transcript: '', lookups: [{ tool: 'find', args: {} }], reply: '', actions: [] }),
    });
    expect(result).toEqual({ transcript: '', reply: '', actions: [], lookups: [] });
  });

  it('keeps the prompt to the map, not the data', () => {
    const prompt = buildAssistantPrompt({
      domain, env: { items: Array.from({ length: 5000 }, (_, i) => `item ${i}`) }, timeContext: 'now', request: 'hi',
      attached: [], history: [], current: [], lookups: [], final: false,
    });
    expect(prompt).toContain('5000 items');
    expect(prompt).not.toContain('item 4999');
    expect(prompt.length).toBeLessThan(4000);
  });

  it('reads envelopes leniently and clips long results', () => {
    expect(parseEnvelope('{"lookups":[{"name":"find","args":[1]}],"actions":"x"}')).toEqual({
      transcript: '', reply: '', lookups: [{ tool: 'find', args: {} }], actions: [],
    });
    const long = Array.from({ length: 400 }, (_, i) => `row ${i}`).join('\n');
    const clipped = clip(long, 200);
    expect(clipped.length).toBeLessThan(260);
    expect(clipped).toContain('cut short');
  });

  it('reads date ranges in local time', () => {
    const now = new Date(2026, 11, 22, 15, 0); // Tuesday
    expect(readRange('last week', now)?.from?.getDate()).toBe(14);
    expect(readRange('last month', now)?.to).toEqual(new Date(2026, 11, 1));
    expect(readRange('last year', now)?.from).toEqual(new Date(2025, 0, 1));
    expect(readRange('today', now)?.from?.getDate()).toBe(22);
    expect(readRange('this week', now)?.from?.getDate()).toBe(21);
    expect(readRange('next week', now)?.from?.getDate()).toBe(28);
    expect(readRange('2026-12-24..2026-12-26', now)?.to.getDate()).toBe(27);
    expect(readRange('overdue', now)?.from).toBeNull();
    expect(readRange('someday', now)).toBeNull();
  });
});
