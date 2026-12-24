import { AppRegistry, AppState, Platform } from 'react-native';

import { AGENT_TASK, beginAgentRun, endAgentRun, updateAgentRun } from '../../modules/patchwork-agent/src';

/**
 * AI work that should finish even if the user leaves the screen or the app.
 *
 * Leaving a screen is easy: the work runs from a store, not a component.
 * Leaving the app needs help from the system. Android freezes apps in the
 * background and React Native stops JS timers there, so a short foreground
 * service with a headless JS task keeps both going. iOS allows about 30
 * seconds, and anything it cuts off is tried again on return.
 */

const running = new Set<object>();
let idle: (() => void)[] = [];

// Android's headless task lasts as long as there is work.
if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask(AGENT_TASK, () => () => (running.size ? new Promise<void>((resolve) => idle.push(resolve)) : Promise.resolve()));
}

export function appIsOpen() {
  return AppState.currentState === 'active';
}

function untilOpen(): Promise<void> {
  if (appIsOpen()) return Promise.resolve();
  return new Promise((resolve) => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      subscription.remove();
      resolve();
    });
  });
}

export interface BackgroundWork {
  /** The Android notification: "Assistant", "Reading your to-dos…". */
  title: string;
  text: string;
  /** Where tapping it goes, e.g. `/assistant`. */
  href: string;
  /**
   * Try once more if it fails after the app went to the background. Only for
   * work that changes nothing until it succeeds, like asking the AI.
   */
  retry?: boolean;
  signal?: AbortSignal;
}

/** Run `work` so that it survives leaving the app. `say` updates the notification. */
export async function runInBackground<T>(info: BackgroundWork, work: (say: (text: string) => void) => Promise<T>): Promise<T> {
  const token = {};
  let left = !appIsOpen();
  const watch = AppState.addEventListener('change', (state) => {
    if (state === 'background') left = true;
  });
  running.add(token);
  beginAgentRun(info.title, info.text, info.href);
  try {
    try {
      return await work(updateAgentRun);
    } catch (error) {
      if (!info.retry || !left || info.signal?.aborted) throw error;
      await untilOpen();
      if (info.signal?.aborted) throw error;
      return await work(updateAgentRun);
    }
  } finally {
    watch.remove();
    running.delete(token);
    if (!running.size) {
      endAgentRun();
      const waiting = idle;
      idle = [];
      waiting.forEach((resolve) => resolve());
    }
  }
}
