import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { hideToast, showToast } from '@/components/ui/toast';
import { taskQuery } from '@/features/tasks/queries';

const SLOW_MS = 2500;
const ID = 'task-sync';

/**
 * Says what a slow sync is doing instead of leaving a spinner up. When a tasks sync
 * takes longer than a few seconds, a toast explains that the last synced to-dos are on
 * screen meanwhile; when it ends offline or fails, another says so; when a slow one
 * finally lands, a short one confirms it. Quick syncs stay silent. Mount once at the root.
 */
export function useSyncToasts() {
  const client = useQueryClient();
  const { isFetching, isError, data } = useQuery(taskQuery);
  const slow = useRef(false);
  /** What the last sync ended as, so staying offline doesn't toast on every retry. */
  const last = useRef<'ok' | 'offline' | 'error'>('ok');
  const fromCache = !!data?.fromCache;
  const offline = data?.warnings[0]?.startsWith("You're offline") ?? false;

  useEffect(() => {
    if (!isFetching) return;
    slow.current = false;
    const timer = setTimeout(() => {
      slow.current = true;
      const showingLastSync = client.getQueryData(taskQuery.queryKey)?.fromCache;
      showToast({
        id: ID,
        icon: 'cloud-sync-outline',
        message: showingLastSync ? 'Still syncing your tasks. Showing your last sync for now.' : 'Still syncing your tasks…',
        duration: 60_000,
      });
    }, SLOW_MS);
    return () => clearTimeout(timer);
  }, [client, isFetching]);

  useEffect(() => {
    if (isFetching) return;
    const wasSlow = slow.current;
    slow.current = false;
    const state = offline || (isError && fromCache) ? 'offline' : isError ? 'error' : 'ok';
    const changed = state !== last.current;
    last.current = state;
    if (state === 'offline') {
      if (changed || wasSlow) {
        showToast({ id: ID, icon: 'cloud-off-outline', message: "You're offline. Showing your last sync; changes go up when you're back." });
      } else hideToast(ID);
    } else if (state === 'error') {
      if (changed || wasSlow) showToast({ id: ID, icon: 'alert-circle-outline', message: "Couldn't sync your tasks. Pull down to try again." });
      else hideToast(ID);
    } else if ((wasSlow || changed) && !data?.warnings.length) {
      showToast({ id: ID, icon: 'check-circle-outline', message: 'Tasks are up to date', duration: 2200 });
    } else {
      hideToast(ID);
    }
    // Reacts to a fetch finishing, not to every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFetching]);
}
