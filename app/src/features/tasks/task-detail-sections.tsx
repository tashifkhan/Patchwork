import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable } from 'react-native';

import { useTheme } from '@/components/theme/context';
import { useDeviceCalendars } from '@/hooks/use-calendars';
import { haptics } from '@/lib/haptics';
import { formatMinutes, taskTime, usePomodoroStore } from '@/stores/pomodoro-store';
import { Text, View } from '@/tw';

/**
 * Left edge shared by the breadcrumb, title, notes and tags: the checkbox's
 * 44dp touch target minus the 10dp it is pulled into the page margin.
 */
export const TEXT_INSET = 34;

export function Divider() {
  const { colors } = useTheme();
  return <View style={{ height: 1, backgroundColor: colors.separator, marginVertical: 6 }} />;
}

/** Things-style section heading: accent label over a hairline. */
export function Heading({ title, detail }: { title: string; detail?: string }) {
  const { colors } = useTheme();
  return (
    <View
      className="flex-row items-end justify-between"
      style={{ marginTop: 28, paddingBottom: 6 }}>
      <Text style={{ fontSize: 17, fontWeight: '700', color: colors.accent }}>{title}</Text>
      {detail ? (
        <Text
          style={{
            fontSize: 14,
            color: colors.text2,
            fontVariant: ['tabular-nums'],
          }}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

/** One soft M3 surface for all the property rows; spacing, not lines, separates them. */
export function PropertyGroup({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        marginTop: 6,
        paddingHorizontal: 16,
        paddingVertical: 4,
        borderRadius: 24,
        borderCurve: 'continuous',
        backgroundColor: colors.bg2,
      }}>
      {children}
    </View>
  );
}

export function PropertyCell({ children }: { children: React.ReactNode; last?: boolean }) {
  return <View style={{ paddingVertical: 12 }}>{children}</View>;
}

export function CalendarCopy({
  open,
  onToggle,
  onCopy,
}: {
  open: boolean;
  onToggle: () => void;
  onCopy: (calendarId: string) => void;
}) {
  const { colors } = useTheme();
  // Listing calendars asks for OS permission, so only query once expanded.
  const calendarsQuery = useDeviceCalendars(open);
  const calendars = calendarsQuery.data ?? [];
  return (
    <View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        android_ripple={{ color: colors.separator }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          minHeight: 56,
        }}>
        <MaterialCommunityIcons name="calendar-plus" size={20} color={colors.accent} />
        <Text className="text-sf-text flex-1 text-base">Add to calendar</Text>
        <MaterialCommunityIcons
          name={open ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={colors.text3}
        />
      </Pressable>
      {open ? (
        <View style={{ paddingLeft: 32, paddingBottom: 8 }}>
          {calendarsQuery.isLoading ? (
            <Text className="text-sf-text-2 py-2 text-sm">Loading calendars…</Text>
          ) : null}
          {calendars.map((calendar) => (
            <Pressable
              key={calendar.id}
              onPress={() => onCopy(calendar.id)}
              accessibilityRole="button"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 44,
              }}>
              <View
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 6,
                  backgroundColor: calendar.color ?? colors.gray,
                }}
              />
              <Text className="text-sf-text text-base">{calendar.title}</Text>
            </Pressable>
          ))}
          {!calendarsQuery.isLoading && calendars.length === 0 ? (
            <Text className="text-sf-text-2 py-2 text-sm">No writable calendars found.</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function FocusSection({ taskUid, taskTitle }: { taskUid: string; taskTitle: string }) {
  const { colors } = useTheme();
  const phase = usePomodoroStore((s) => s.phase);
  const activeUid = usePomodoroStore((s) => s.taskUid);
  const sessions = usePomodoroStore((s) => s.sessions);
  const isMine = phase !== 'idle' && activeUid === taskUid;
  const logged = useMemo(() => taskTime(sessions, taskUid), [sessions, taskUid]);
  const task = { uid: taskUid, title: taskTitle };

  return (
    <>
      <Heading title="Focus" />
      <View className="flex-row items-center justify-between" style={{ minHeight: 56 }}>
        <View className="flex-1 flex-row items-center gap-3">
          <MaterialCommunityIcons name="timer-outline" size={20} color={colors.accent} />
          <Text className="text-sf-text flex-1 text-base">
            {isMine
              ? phase === 'stopwatch'
                ? 'Tracking time'
                : phase === 'break'
                  ? 'On a break'
                  : 'Focusing'
              : logged.total > 0
                ? `${formatMinutes(logged.today)} today · ${formatMinutes(logged.total)} total`
                : 'No time logged yet'}
          </Text>
        </View>
        <View className="flex-row gap-4">
          {isMine ? (
            <Pressable accessibilityRole="button" onPress={() => router.push('/pomodoro')} hitSlop={8}>
              <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>Open</Text>
            </Pressable>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Start a pomodoro on this to-do"
                onPress={() => {
                  haptics.impact('medium');
                  void usePomodoroStore.getState().start(task);
                  router.push('/pomodoro');
                }}
                hitSlop={8}>
                <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>Pomodoro</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Track time on this to-do with a stopwatch"
                onPress={() => {
                  haptics.impact('medium');
                  void usePomodoroStore.getState().startStopwatch(task);
                  router.push('/pomodoro');
                }}
                hitSlop={8}>
                <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>Track</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </>
  );
}
