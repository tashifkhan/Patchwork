import { useCanGoBack, usePathname } from 'expo-router';
import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { BackHandler, Platform } from 'react-native';

import { useTheme } from '@/components/theme/context';

import {
  notifyScreenSettled,
  predictiveBackAvailable,
  setBackBackground,
  setBackIntercept,
} from '../../modules/patchwork-back/src';

/*
 * Android predictive back.
 *
 * When nothing in the app would handle back, Patchwork tells Android so and
 * the system plays its own back-to-home preview. When back pops a screen, or
 * goes from another tab to Tasks, the native module (modules/patchwork-back)
 * previews it: the screen shrinks toward the swipe and the one it returns to
 * shows behind it. Releasing goes back; pulling back cancels.
 *
 * Any screen that handles back itself (an inline editor, a search field) has
 * to register with `registerBackHandler`, or Android takes the gesture and
 * leaves the app. Those presses get no preview, since they close something
 * inside the screen rather than the screen.
 */

let handlerCount = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => handlerCount;

/**
 * Handle Android back on this screen. `handler` returns true when it consumed
 * the press. Returns the cleanup, which suits `useFocusEffect`.
 */
export function registerBackHandler(handler: () => boolean): () => void {
  if (Platform.OS !== 'android') return () => {};
  const subscription = BackHandler.addEventListener('hardwareBackPress', handler);
  handlerCount += 1;
  listeners.forEach((listener) => listener());
  return () => {
    subscription.remove();
    handlerCount -= 1;
    listeners.forEach((listener) => listener());
  };
}

export function PredictiveBackRoot({ children }: { children: ReactNode }) {
  if (Platform.OS !== 'android' || !predictiveBackAvailable) return <>{children}</>;
  return <AndroidPredictiveBack>{children}</AndroidPredictiveBack>;
}

function AndroidPredictiveBack({ children }: { children: ReactNode }) {
  const canGoBack = useCanGoBack();
  const screenHandlers = useSyncExternalStore(subscribe, snapshot);
  const intercept = canGoBack || screenHandlers > 0;
  const previewNavigation = canGoBack && screenHandlers === 0;

  useEffect(() => {
    setBackIntercept(intercept, previewNavigation);
  }, [intercept, previewNavigation]);

  const { colors } = useTheme();
  useEffect(() => setBackBackground(colors.bg), [colors.bg]);

  // Two frames: one for React to commit the new route, one for it to paint.
  const pathname = usePathname();
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(notifyScreenSettled);
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [pathname]);

  return <>{children}</>;
}
