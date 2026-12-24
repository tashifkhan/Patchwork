import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

/**
 * Storage for a store that changes on every keystroke. Writes wait for a
 * pause in typing, and turning the state into JSON waits with them. Leaving
 * the app writes at once: timers stop in the background.
 */
export function debouncedStorage<S>(delay = 500): PersistStorage<S> {
  const waiting = new Map<string, StorageValue<S>>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  function flush() {
    if (timer) clearTimeout(timer);
    timer = null;
    for (const [name, value] of waiting) void AsyncStorage.setItem(name, JSON.stringify(value)).catch(() => {});
    waiting.clear();
  }
  AppState.addEventListener('change', (state) => {
    if (state !== 'active') flush();
  });

  return {
    getItem: async (name) => {
      const raw = await AsyncStorage.getItem(name);
      return raw ? (JSON.parse(raw) as StorageValue<S>) : null;
    },
    setItem: (name, value) => {
      waiting.set(name, value);
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, delay);
    },
    removeItem: (name) => {
      waiting.delete(name);
      return AsyncStorage.removeItem(name);
    },
  };
}
