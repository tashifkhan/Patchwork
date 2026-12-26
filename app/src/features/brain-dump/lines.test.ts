import { describe, expect, it } from 'bun:test';

import { countThoughts, mergeNotes, splitPage, unsortedText } from './lines';

describe('what is left to sort', () => {
  it('is the whole page before the first sort', () => {
    expect(unsortedText({ text: ' milk\nbread \n', sortedText: null })).toBe('milk\nbread');
    expect(unsortedText(undefined)).toBe('');
  });

  it('is only what was added after a sort', () => {
    expect(unsortedText({ text: 'milk\nbread\ncall mum', sortedText: 'milk\nbread' })).toBe('call mum');
    expect(unsortedText({ text: 'milk\nbread\n', sortedText: 'milk\nbread' })).toBe('');
  });

  it('does not send the page again when an earlier line changes', () => {
    const { fresh, sorted } = splitPage({ text: 'oat milk\nbread\ncall mum', sortedText: 'milk\nbread' });
    expect(fresh).toBe('oat milk\ncall mum');
    expect(sorted).toBe('bread');
  });

  it('sends an extended line whole, not just its new ending', () => {
    expect(unsortedText({ text: 'milk and eggs', sortedText: 'milk' })).toBe('milk and eggs');
  });

  it('copes with lines moved, deleted and repeated', () => {
    expect(unsortedText({ text: 'bread\nmilk', sortedText: 'milk\nbread' })).toBe('');
    expect(unsortedText({ text: 'bread', sortedText: 'milk\nbread' })).toBe('');
    expect(unsortedText({ text: 'milk\nmilk', sortedText: 'milk' })).toBe('milk');
  });

  it('keeps indentation under a new line', () => {
    expect(unsortedText({ text: 'milk\ntrip\n  passport\n  tickets', sortedText: 'milk' })).toBe('trip\n  passport\n  tickets');
  });
});

it('counts thoughts and merges notes', () => {
  expect(countThoughts('a\n\n b\n')).toBe(2);
  expect(mergeNotes({ title: 'A', markdown: 'x' }, { title: 'B', markdown: 'y' })).toEqual({ title: 'A', markdown: 'x\n\ny' });
  expect(mergeNotes(null, { title: 'B', markdown: 'y' })).toEqual({ title: 'B', markdown: 'y' });
});
