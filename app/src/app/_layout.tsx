import '../global.css';

import Constants from 'expo-constants';
import * as SplashScreen from 'expo-splash-screen';
import { router, type ErrorBoundaryProps, type Href } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { focusManager, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppState, Platform, Pressable } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AnimatedSplash } from '@/components/splash/animated-splash';
import { ThemeProvider } from '@/components/theme/provider';
import { KeyboardProvider } from '@/components/ui/keyboard';
import { AppLockGate } from '@/components/app-lock';
import { AssistantDock } from '@/components/assistant/assistant-dock';
import { OnboardingGate } from '@/components/onboarding/onboarding';
import { PredictiveBackRoot } from '@/components/predictive-back';
import { PatchMascot } from '@/components/mascot/patch-mascot';
import { ConfettiHost } from '@/components/ui/confetti';
import { useReconnectSync } from '@/hooks/use-offline';
import { useDeckBoards } from '@/features/boards/queries';
import { useJiraBoards } from '@/features/boards/use-board-detail';
import { seedTasksFromCache, taskQuery } from '@/features/tasks/queries';
import { useSyncToasts } from '@/features/sync/sync-toasts';
import { ToastHost } from '@/components/ui/toast';
import { loadCustomFonts } from '@/lib/fonts';
import { DURATION } from '@/lib/motion';
import { loadOutbox, useOutboxStore } from '@/features/sync/outbox';
import { flushOutbox } from '@/features/sync/replay';
import { useShortcutActions } from '@/features/shortcuts/shortcut-actions';
import { startNotificationResponseObserver, syncTaskReminders } from '@/lib/notifications';
import { queryClient, queryKeys } from '@/lib/query-client';
import { ANDROID_PUSH, sheetScreenOptions } from '@/lib/screen-options';
import { syncBrainDumpReminders } from '@/stores/brain-dump-store';
import { usePomodoroStore } from '@/stores/pomodoro-store';
import { useSettingsStore } from '@/stores/settings-store';
import { useGitHubSessionStore } from '@/stores/github-session-store';
import { Text, View } from '@/tw';

SplashScreen.preventAutoHideAsync().catch(() => {});
// The in-app `AnimatedSplash` paints the same frame underneath, so the native
// splash can cross-fade out instead of popping.
SplashScreen.setOptions({ duration: DURATION.medium1, fade: true });

/**
 * How long to wait on persisted settings before starting without them.
 *
 * `preventAutoHideAsync` means nothing dismisses the splash but us, so a
 * rehydration that never settles — a wedged AsyncStorage, a native module that
 * failed to link — would otherwise leave the app frozen on the splash with no
 * error and no way forward. Starting on defaults is a far better failure than
 * that; if the read lands later, zustand updates state and the UI re-themes.
 *
 * The real read is single-digit milliseconds, so this only ever trips on a
 * genuine fault.
 */
const HYDRATION_TIMEOUT = 4000;

// Start reading the last sync before rendering, alongside the network fetch.
if (process.env.EXPO_OS !== 'web') void seedTasksFromCache(queryClient);

export default function RootLayout() {
  const hydrated = useSettingsStore((state) => state.hydrated);
  const [hydrationTimedOut, setHydrationTimedOut] = useState(false);
  const ready = hydrated || hydrationTimedOut;
  // The native splash may only go once the JS overlay is actually on screen,
  // otherwise its fade-out reveals a blank window for a frame or two.
  const [overlayShown, setOverlayShown] = useState(false);

  useEffect(() => {
    if (hydrated) return;
    const timer = setTimeout(() => setHydrationTimedOut(true), HYDRATION_TIMEOUT);
    return () => clearTimeout(timer);
  }, [hydrated]);

  useEffect(() => {
    if (ready && overlayShown) SplashScreen.hideAsync().catch(() => {});
  }, [ready, overlayShown]);

  // Never leave the native splash up because the overlay failed to lay out.
  useEffect(() => {
    const timer = setTimeout(
      () => SplashScreen.hideAsync().catch(() => {}),
      HYDRATION_TIMEOUT + 1000
    );
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let active = true;
    let stopObserver = () => {};
    if (process.env.EXPO_OS !== 'web' && Constants.appOwnership !== 'expo') {
      Promise.all([import('@/widgets/background'), import('@/widgets/observer')])
        .then(([background, observer]) => {
          if (!active) return;
          stopObserver = observer.startWidgetObserver();
          return background.registerWidgetBackgroundRefresh();
        })
        .catch((error) => {
          // Widgets are optional; say why they stopped updating instead of failing silently.
          console.warn('Widget observer failed to start', error);
        });
    }
    return () => {
      active = false;
      stopObserver();
    };
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Tracks the keyboard app-wide, frame by frame, for every keyboard-aware
          scroll view and for bars that ride on top of the keyboard. */}
      <KeyboardProvider>
        <QueryClientProvider client={queryClient}>
          <NativeRuntimeCoordinator />
          <ThemeProvider>
            <PredictiveBackRoot>
              <Stack
                screenOptions={{
                  headerShown: false,
                  ...(Platform.OS === 'android' ? { animation: ANDROID_PUSH } : null),
                  // iOS: the round glass chevron with no label, as in Settings, on
                  // every screen pushed here (review, scan...).
                  ...(Platform.OS === 'ios' ? { headerBackButtonDisplayMode: 'minimal' as const } : null),
                }}>
                <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Tasks' }} />
                <Stack.Screen
                  name="new-task"
                  // Android creates on a full page that slides in; iOS keeps the form sheet.
                  options={Platform.OS === 'android' ? { headerShown: false } : sheetScreenOptions([0.72, 1.0], 'New Task')}
                />
                {/*
                  Root-level so it can be presented over the `new-task` sheet. While
                  it lived in `(tabs)/(tasks)` the push targeted a navigator sitting
                  below the sheet, which made the picker unreachable while creating.
                */}
                <Stack.Screen name="tags" options={sheetScreenOptions([0.72, 1.0], 'Tags')} />
                {/*
                  AI import review. Pushed from the add dialog (natural language or a
                  photo); nothing is written until the user taps Create.
                */}
                <Stack.Screen
                  name="ai-review"
                  options={{ headerShown: true, headerLargeTitle: false, title: 'Review tasks' }}
                />
                {/* Slack import: pick Slack List items to turn into tasks. */}
                <Stack.Screen
                  name="slack-import"
                  options={{ headerShown: true, headerLargeTitle: false, title: 'Import from Slack' }}
                />
                <Stack.Screen
                  name="assistant-instructions"
                  options={sheetScreenOptions([0.85, 1.0], 'Custom instructions')}
                />
                <Stack.Screen
                  name="assistant-history"
                  options={sheetScreenOptions([0.85, 1.0], 'Assistant history')}
                />
                <Stack.Screen
                  name="new-card"
                  options={sheetScreenOptions([0.72, 1.0], 'New Card')}
                />
                <Stack.Screen
                  name="new-issue"
                  options={sheetScreenOptions([0.72, 1.0], 'New Issue')}
                />
                <Stack.Screen
                  name="new-board"
                  options={sheetScreenOptions([0.55, 0.85], 'New Board')}
                />
                <Stack.Screen
                  name="column"
                  options={sheetScreenOptions([0.55, 0.85], 'Column')}
                />
                <Stack.Screen
                  name="reorder-columns"
                  options={sheetScreenOptions([0.6, 1.0], 'Reorder Columns')}
                />
                <Stack.Screen
                  name="edit-list"
                  options={sheetScreenOptions([0.55, 0.85], 'Edit List')}
                />
                <Stack.Screen name="pomodoro" options={sheetScreenOptions([0.72, 1.0], 'Focus')} />
                <Stack.Screen name="brain-dump" options={sheetScreenOptions([0.85, 1.0], 'Brain dump')} />
                <Stack.Screen name="share-tasks" options={sheetScreenOptions([0.85, 1.0], 'Share')} />
                <Stack.Screen name="list-text" options={sheetScreenOptions([1.0], 'Edit as text')} />
                <Stack.Screen name="lists" options={{ title: 'Lists' }} />
                <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', headerShown: false }} />
              </Stack>
            </PredictiveBackRoot>
            <ConfettiHost />
            {process.env.EXPO_OS !== 'web' ? <AssistantDock /> : null}
            <ToastHost />
            <OnboardingGate />
            {process.env.EXPO_OS !== 'web' ? <AppLockGate /> : null}
            <AnimatedSplash ready={ready} onLayout={() => setOverlayShown(true)} />
          </ThemeProvider>
        </QueryClientProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  // `RootLayout` never mounted if we are here, so nothing else will take the
  // native splash down — without this the crash is invisible behind it.
  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <View className="bg-sf-bg flex-1 items-center justify-center gap-4 px-8">
          <PatchMascot mood="oops" size={170} interactive={false} />
          <Text selectable className="text-sf-text text-center text-xl font-semibold">
            Patchwork hit an unexpected error
          </Text>
          <Text selectable className="text-sf-text-2 text-center text-sm">
            {error.message}
          </Text>
          <Pressable accessibilityRole="button" onPress={retry}>
            <Text className="text-sf-blue text-base font-semibold">Try again</Text>
          </Pressable>
        </View>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

function NativeRuntimeCoordinator() {
  const tasksQuery = useQuery(taskQuery);
  // Keep board lists active so they refresh on app focus even before the tab opens.
  useDeckBoards(process.env.EXPO_OS !== 'web');
  useJiraBoards(process.env.EXPO_OS !== 'web');
  const initializeGitHub = useGitHubSessionStore((state) => state.initialize);
  const notificationsEnabled = useSettingsStore((state) => state.notificationsEnabled);
  const defaultReminderOffsets = useSettingsStore((state) => state.defaultReminderOffsets);

  useEffect(() => {
    if (process.env.EXPO_OS !== 'web') initializeGitHub();
  }, [initializeGitHub]);

  // Offline: keep showing the cache, and resync on our own once it's back.
  useReconnectSync();

  // A toast says what's happening if a sync drags on.
  useSyncToasts();

  // Quick actions, Siri and assistant requests queued while JS wasn't running.
  useShortcutActions();

  // Send anything saved offline: at launch, on return to the app, and every
  // 30 seconds while something is still waiting.
  useEffect(() => {
    if (process.env.EXPO_OS === 'web') return;
    const flush = () => void flushOutbox().catch(() => {});
    void loadOutbox().then(flush).catch(() => {});
    const subscription = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
      if (state === 'active') flush();
    });
    const timer = setInterval(() => {
      const waiting = useOutboxStore.getState().entries.some((entry) => entry.lastError == null);
      if (AppState.currentState === 'active' && waiting) flush();
    }, 30_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, []);

  // A running focus timer survives relaunches: catch up on phases that ended
  // while the app was closed and put the live timer back.
  useEffect(() => {
    if (process.env.EXPO_OS === 'web') return;
    const wake = () => {
      const timer = usePomodoroStore.getState();
      void timer.settle().then(() => usePomodoroStore.getState().refreshLive());
    };
    const unsub = usePomodoroStore.persist.onFinishHydration(wake);
    if (usePomodoroStore.persist.hasHydrated()) wake();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void usePomodoroStore.getState().settle();
    });
    return () => {
      unsub();
      subscription.remove();
    };
  }, []);

  // Apple Reminders and phone calendar events change in other apps. Read them
  // again whenever Patchwork comes back, so a reminder ticked in Reminders or
  // an event moved in Google Calendar shows here without a pull to refresh.
  useEffect(() => {
    if (process.env.EXPO_OS === 'web') return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const { appleReminders, deviceEvents } = useSettingsStore.getState();
      if (appleReminders) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.tasks });
        void queryClient.invalidateQueries({ queryKey: queryKeys.taskLists });
      }
      if (deviceEvents) void queryClient.invalidateQueries({ queryKey: ['device-events'] });
    });
    return () => subscription.remove();
  }, []);

  // Imported fonts have to be registered again on every launch.
  const customFonts = useSettingsStore((state) => state.customFonts);
  useEffect(() => {
    if (process.env.EXPO_OS !== 'web' && customFonts.length) void loadCustomFonts(customFonts);
  }, [customFonts]);

  // Brain dump nudges follow their settings (and the master notifications switch).
  const brainDumpReminders = useSettingsStore((state) => state.brainDumpReminders);
  const brainDumpTimes = useSettingsStore((state) => state.brainDumpTimes);
  const settingsHydrated = useSettingsStore((state) => state.hydrated);
  useEffect(() => {
    if (process.env.EXPO_OS === 'web' || !settingsHydrated) return;
    void syncBrainDumpReminders();
  }, [brainDumpReminders, brainDumpTimes, notificationsEnabled, settingsHydrated]);

  useEffect(() => {
    if (!tasksQuery.data) return;
    syncTaskReminders(tasksQuery.data.tasks, tasksQuery.data.complete).catch(() => {});
  }, [tasksQuery.data, notificationsEnabled, defaultReminderOffsets]);

  useEffect(() => {
    let active = true;
    let stop = () => {};
    startNotificationResponseObserver((ref) => {
      router.push({
        pathname: '/task/[uid]',
        params: { ...ref },
      });
    }, (href) => {
      if (href === '/pomodoro' || href === '/brain-dump') router.push(href);
      // An assistant that finished in the background.
      else if (href === '/assistant' || href.startsWith('/deck/assistant/')) router.navigate(href as Href);
    }).then((cleanup) => {
      if (active) stop = cleanup;
      else cleanup();
    });
    return () => {
      active = false;
      stop();
    };
  }, []);

  return null;
}
