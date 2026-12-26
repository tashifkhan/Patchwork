import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';

import { useUiStore } from '@/stores/ui-store';

/**
 * Deep links from home-screen shortcuts, Siri and assistants: `?dictate=1` opens
 * dictation, `?list=<id>` opens a pinned list and `?smart=today` shows Today across
 * every list. Each is cleared once handled, so the same link works again next time.
 */
export function useTaskLinks({ onList, onToday, onDictate }: { onList: () => void; onToday: () => void; onDictate: () => void }) {
  const { dictate, list, smart } = useLocalSearchParams<{ dictate?: string; list?: string; smart?: string }>();
  const setSelectedListId = useUiStore((s) => s.setSelectedListId);
  const setSelectedTag = useUiStore((s) => s.setSelectedTag);

  const follow = useEffectEvent(() => {
    if (typeof list === 'string' && list) {
      setSelectedListId(list);
      setSelectedTag(null);
      onList();
    }
    if (smart === 'today') {
      setSelectedListId(null);
      setSelectedTag(null);
      onToday();
    }
    if (dictate && process.env.EXPO_OS !== 'web') onDictate();
    router.setParams({ dictate: undefined, list: undefined, smart: undefined });
  });
  useEffect(() => {
    if (!dictate && !list && !smart) return;
    // A frame's delay lets the screen settle first.
    const frame = requestAnimationFrame(() => follow());
    return () => cancelAnimationFrame(frame);
  }, [dictate, list, smart]);
}
