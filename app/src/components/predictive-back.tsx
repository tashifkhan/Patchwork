import { useCanGoBack } from 'expo-router';
import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { BackHandler, Platform, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/components/theme/context';
import {
  addBackGestureListener,
  predictiveBackAvailable,
  setBackIntercept,
} from '../../modules/patchwork-back/src';

/*
 * Android predictive back.
 *
 * When nothing in the app would handle back, Patchwork tells Android so and
 * the system plays its own back-to-home preview. Otherwise the native module
 * streams the swipe here and the whole app shrinks toward the swipe, following
 * the Material 3 full-screen predictive back spec (90% scale, a width/20 - 8dp
 * shift, rounded corners). Releasing pops the screen; pulling back cancels.
 *
 * Any screen that handles back itself (an inline editor, a search field) has
 * to register with `registerBackHandler`, or Android takes the gesture and
 * leaves the app.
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

const MAX_SCALE_LOSS = 0.1;
const MAX_RADIUS = 28;
const SETTLE = { duration: 220, easing: Easing.out(Easing.cubic) };

export function PredictiveBackRoot({ children }: { children: ReactNode }) {
  if (Platform.OS !== 'android' || !predictiveBackAvailable) return <>{children}</>;
  return <AndroidPredictiveBack>{children}</AndroidPredictiveBack>;
}

function AndroidPredictiveBack({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const canGoBack = useCanGoBack();
  const screenHandlers = useSyncExternalStore(subscribe, snapshot);
  const intercept = canGoBack || screenHandlers > 0;
  // A screen handler closes something inside the screen, so the screen itself
  // should not preview leaving.
  const previewNavigation = canGoBack && screenHandlers === 0;

  const progress = useSharedValue(0);
  const direction = useSharedValue(1);
  const shift = Math.max(width / 20 - 8, 0);

  useEffect(() => {
    setBackIntercept(intercept);
  }, [intercept]);

  useEffect(() => addBackGestureListener({
    onStart: (event) => {
      direction.value = event.edge === 'left' ? 1 : -1;
      progress.value = previewNavigation ? event.progress : 0;
    },
    onProgress: (event) => {
      if (previewNavigation) progress.value = event.progress;
    },
    onCancel: () => {
      progress.value = withTiming(0, SETTLE);
    },
    onCommit: () => {
      progress.value = withTiming(0, SETTLE);
    },
  }), [direction, previewNavigation, progress]);

  const style = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      borderRadius: MAX_RADIUS * Math.min(p * 4, 1),
      transform: [
        { translateX: direction.value * shift * p },
        { scale: 1 - MAX_SCALE_LOSS * p },
      ],
    };
  });

  return (
    <Animated.View style={[styles.fill, { backgroundColor: colors.bg3 }]}>
      <Animated.View style={[styles.fill, styles.clip, style]}>{children}</Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clip: { overflow: 'hidden' },
});
