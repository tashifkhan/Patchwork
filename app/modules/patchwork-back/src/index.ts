import { requireOptionalNativeModule } from 'expo';
import type { EventSubscription } from 'expo-modules-core';

export type BackEdge = 'left' | 'right';

export interface BackGestureEvent {
  edge: BackEdge;
  /** 0 at the start of the swipe, 1 at full travel. */
  progress: number;
}

type NativeModule = {
  setIntercept(enabled: boolean): void;
  pressHandled(): void;
  addListener(event: 'onBackStart' | 'onBackProgress', listener: (e: BackGestureEvent) => void): EventSubscription;
  addListener(event: 'onBackCancel' | 'onBackCommit', listener: () => void): EventSubscription;
};

// Optional so a dev client built before this module existed keeps running
// with React Native's stock back handling.
const native = requireOptionalNativeModule<NativeModule>('PatchworkBack');

export const predictiveBackAvailable = native != null;

/** Tell Android whether the app consumes back right now. False hands it to the system. */
export function setBackIntercept(enabled: boolean) {
  native?.setIntercept(enabled);
}

/** Confirm a back press reached JS, so the native callback turns back on. */
export function backPressHandled() {
  native?.pressHandled();
}

export function addBackGestureListener(listeners: {
  onStart?: (event: BackGestureEvent) => void;
  onProgress?: (event: BackGestureEvent) => void;
  onCancel?: () => void;
  onCommit?: () => void;
}): () => void {
  if (!native) return () => {};
  const subscriptions = [
    listeners.onStart && native.addListener('onBackStart', listeners.onStart),
    listeners.onProgress && native.addListener('onBackProgress', listeners.onProgress),
    listeners.onCancel && native.addListener('onBackCancel', listeners.onCancel),
    listeners.onCommit && native.addListener('onBackCommit', listeners.onCommit),
  ];
  return () => {
    for (const subscription of subscriptions) subscription?.remove();
  };
}
