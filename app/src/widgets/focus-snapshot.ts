import { Platform } from 'react-native';

import { recentHistory, streak, usePomodoroStore } from '@/stores/pomodoro-store';
import { useSettingsStore } from '@/stores/settings-store';

import FocusWidget from './FocusWidget';
import type { FocusProps } from './shared/types';

const weekdayNarrow = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });

/** The Focus widget's props from the timer store and settings. */
export function buildFocusSnapshot(now: Date = new Date()): FocusProps {
  const state = usePomodoroStore.getState();
  const week = recentHistory(state.history, 7, now);
  const today = week[week.length - 1];
  return {
    generatedAt: now.getTime(),
    phase: state.phase,
    endsAt: state.endsAt,
    startedAt: state.startedAt,
    paused: state.phase !== 'idle' && state.endsAt == null && state.startedAt == null,
    phaseMinutes: state.phaseMinutes,
    workMinutes: useSettingsStore.getState().pomodoroWorkMinutes,
    taskTitle: state.taskTitle,
    todayMinutes: today?.minutes ?? 0,
    todaySessions: today?.sessions ?? 0,
    streak: streak(state.history, now),
    week: week.map((day) => ({ key: day.key, weekday: weekdayNarrow.format(day.date), minutes: day.minutes })),
  };
}

/** Push the Focus widget. No-op on web. */
export function pushFocusWidget(): void {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  const snap = buildFocusSnapshot();
  FocusWidget.updateSnapshot(snap);
  if (Platform.OS === 'ios') {
    // Roll the day's totals over at midnight without the app.
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timeline = [{ date: now, props: snap }];
    // A running countdown flips to "done" when it ends, so the widget doesn't show a stale timer.
    if (snap.endsAt && snap.endsAt > now.getTime()) {
      timeline.push({ date: new Date(snap.endsAt), props: { ...snap, phase: 'idle', endsAt: null } });
    }
    timeline.push({ date: midnight, props: buildFocusSnapshot(midnight) });
    FocusWidget.updateTimeline(timeline.sort((a, b) => a.date.getTime() - b.date.getTime()));
  }
}
