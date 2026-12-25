/** Which lines of a day's page still need sorting. Pure, so it can be tested. */

export interface SortablePage {
  text: string;
  /** The page as it was last sorted. */
  sortedText: string | null;
}

/**
 * Splits a page into lines the AI already sorted and lines it hasn't seen.
 * It compares line by line, so fixing a typo near the top or moving lines
 * around doesn't send the whole page again and make every to-do twice. A
 * line that was edited counts as new, whole, never as a loose ending.
 */
export function splitPage(page: SortablePage | undefined): { fresh: string; sorted: string } {
  if (!page) return { fresh: '', sorted: '' };
  if (!page.sortedText) return { fresh: page.text.trim(), sorted: '' };
  const seen = new Map<string, number>();
  for (const line of page.sortedText.split('\n')) {
    const key = line.trim();
    if (key) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const fresh: string[] = [];
  const sorted: string[] = [];
  for (const line of page.text.split('\n')) {
    const key = line.trim();
    const left = seen.get(key) ?? 0;
    if (!key) continue;
    if (left) {
      seen.set(key, left - 1);
      sorted.push(line);
    } else fresh.push(line);
  }
  // Indentation inside the new part says what belongs to what, so only the ends are trimmed.
  return { fresh: fresh.join('\n').trim(), sorted: sorted.join('\n').trim() };
}

/** Text added or changed since the last sort. */
export function unsortedText(page: SortablePage | undefined): string {
  return splitPage(page).fresh;
}

export function countThoughts(text: string): number {
  return text.split('\n').filter((line) => line.trim()).length;
}

/** A second sort the same day adds to the note instead of replacing it. */
export function mergeNotes<N extends { title: string; markdown: string }>(previous: N | null, next: N | null): N | null {
  if (!previous) return next;
  if (!next) return previous;
  return { ...previous, markdown: `${previous.markdown}\n\n${next.markdown}` };
}
