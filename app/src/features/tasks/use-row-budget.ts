import { startTransition, useEffect, useState } from 'react';

/** Enough to fill a tall phone or a tablet pane. */
const FIRST_ROWS = 24;

/**
 * How many rows the list may draw. A long list draws its first screenful alone, so there is
 * something to read, then all the rest together. Two steps, not many: each one lays out the whole
 * list again, and adding 24 rows at a time took nearly twice as long as drawing everything at once.
 */
export function useRowBudget(total: number) {
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (all || total === 0) return;
    const frame = requestAnimationFrame(() => startTransition(() => setAll(true)));
    return () => cancelAnimationFrame(frame);
  }, [all, total]);
  return all ? Infinity : FIRST_ROWS;
}
