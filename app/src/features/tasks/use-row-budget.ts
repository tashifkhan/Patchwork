import { startTransition, useEffect, useState } from 'react';

/** Enough to fill a tall phone or a tablet pane. */
const FIRST_ROWS = 24;
const ROWS_PER_STEP = 24;

/**
 * Long lists draw the first screenful at once and the rest over the next frames, so
 * opening one doesn't hold up the screen. Every row still ends up mounted, which
 * open-in-place cards and dragging rely on.
 */
export function useRowBudget(total: number) {
  const [budget, setBudget] = useState(FIRST_ROWS);
  useEffect(() => {
    if (budget >= total) return;
    const frame = requestAnimationFrame(() => startTransition(() => setBudget(budget + ROWS_PER_STEP)));
    return () => cancelAnimationFrame(frame);
  }, [budget, total]);
  return budget;
}
