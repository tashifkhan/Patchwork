import { requireOptionalNativeModule } from 'expo';
import type { EventSubscription } from 'expo-modules-core';
import { BackHandler, Platform } from 'react-native';

export type BackEdge = 'left' | 'right';

export interface BackGestureEvent {
  edge: BackEdge;
  /** 0 at the start of the swipe, 1 at full travel. */
  progress: number;
}

type NativeModule = {
  setIntercept(enabled: boolean): void;
  systemBack(): void;
  addListener(event: 'onBackStart' | 'onBackProgress', listener: (e: BackGestureEvent) => void): EventSubscription;
  addListener(event: 'onBackCancel' | 'onBackCommit', listener: () => void): EventSubscription;
};

// Optional so a dev client built before this module existed keeps running
// with React Native's stock back handling.
const native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeModule>('PatchworkBack') : null;

export const predictiveBackAvailable = native != null;

// BackHandler calls exitApp when no listener takes a press, and apps call it
// directly. Stock exitApp runs the default back through the activity's
// dispatcher, where our callback would catch it and send it back to JS.
// systemBack runs the same default with the callback off.
if (native) {
  (BackHandler as { exitApp: () => void }).exitApp = () => native.systemBack();
}

/** Tell Android whether the app consumes back right now. False hands it to the system. */
export function setBackIntercept(enabled: boolean) {
  native?.setIntercept(enabled);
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
