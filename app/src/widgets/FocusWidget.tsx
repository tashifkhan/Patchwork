import { HStack, Image, Link, ProgressView, RoundedRectangle, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  background,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  padding,
  progressViewStyle,
  tint,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { FocusProps } from './shared/types';

// iOS Focus widget: the focus timer at a glance. Idle shows today's focus time and the streak;
// a running phase shows a SwiftUI timer that ticks on its own against `endsAt` (or up from
// `startedAt` for the stopwatch), so the widget needs no refresh while it counts.
// See TodayWidget.tsx for why helpers live inside the layout and how Liquid Glass works.
const FocusWidgetView = (props: FocusProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const family = env.widgetFamily ?? 'systemSmall';
  const accented = env.widgetRenderingMode === 'accented';
  const dark = env.colorScheme === 'dark';
  const isSmall = family === 'systemSmall';

  const card = dark ? '#1C1C1E' : '#FFFFFF';
  const primary = { type: 'hierarchical', style: 'primary' } as const;
  const secondary = { type: 'hierarchical', style: 'secondary' } as const;
  const tertiary = { type: 'hierarchical', style: 'tertiary' } as const;
  const quaternary = { type: 'hierarchical', style: 'quaternary' } as const;
  const quinary = { type: 'hierarchical', style: 'quinary' } as const;
  const orange = accented ? primary : '#FF9500';
  const green = accented ? primary : '#34C759';
  const blue = accented ? primary : '#1A7CF5';

  const phase = props?.phase ?? 'idle';
  const now = env.date ? new Date(env.date).getTime() : Date.now();
  const paused = phase !== 'idle' && (props?.paused ?? false);
  // A countdown whose end has passed is over, even if the app hasn't pushed the idle state yet.
  const countdownLive = (phase === 'work' || phase === 'break') && !paused && (props?.endsAt ?? 0) > now;
  const stopwatchLive = phase === 'stopwatch' && !paused && props?.startedAt != null;
  const running = countdownLive || stopwatchLive;
  const idle = !running && !paused;

  const accent = phase === 'break' ? green : orange;
  const glyph = paused
    ? 'pause.circle.fill'
    : phase === 'stopwatch'
      ? 'stopwatch.fill'
      : phase === 'break'
        ? 'cup.and.saucer.fill'
        : 'timer';
  const title = idle ? 'Focus' : phase === 'break' ? 'Break' : phase === 'stopwatch' ? 'Stopwatch' : 'Focus';

  const formatMinutes = (minutes: number) => {
    const m = Math.max(0, Math.round(minutes));
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    return m % 60 === 0 ? `${h}h` : `${h}h ${m % 60}m`;
  };

  const header = (
    <HStack spacing={6} alignment="center">
      <Image
        systemName={glyph}
        size={14}
        modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(idle ? orange : accent), widgetAccentedRenderingMode('accented')]}
      />
      <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(primary)]}>{title}</Text>
      <Spacer />
      {paused ? (
        <Text modifiers={[font({ size: 12, weight: 'medium' }), foregroundStyle(secondary)]}>Paused</Text>
      ) : null}
    </HStack>
  );

  const endsAt = props?.endsAt ?? 0;
  const startsAt = Math.min(now, endsAt - (props?.phaseMinutes ?? 25) * 60000);
  const clockSize = isSmall ? 34 : 38;
  const clock = countdownLive ? (
    <Text
      timerInterval={{ lower: new Date(startsAt), upper: new Date(endsAt) }}
      countsDown
      modifiers={[font({ size: clockSize, weight: 'semibold' }), monospacedDigit(), foregroundStyle(primary), lineLimit(1)]}
    />
  ) : stopwatchLive ? (
    <Text
      date={new Date(props!.startedAt!)}
      dateStyle="timer"
      modifiers={[font({ size: clockSize, weight: 'semibold' }), monospacedDigit(), foregroundStyle(primary), lineLimit(1)]}
    />
  ) : null;

  const taskLine = props?.taskTitle ? (
    <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary), lineLimit(isSmall ? 2 : 1)]}>{props.taskTitle}</Text>
  ) : null;

  const startButton = (
    <HStack
      spacing={5}
      alignment="center"
      modifiers={[padding({ horizontal: 10, vertical: 5 }), background(quinary), clipShape('capsule')]}>
      <Image systemName="play.fill" size={10} modifiers={[foregroundStyle(blue), widgetAccentedRenderingMode('accented')]} />
      <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(blue)]}>
        {`Start ${props?.workMinutes ?? 25} min`}
      </Text>
    </HStack>
  );

  let main;
  if (running) {
    main = (
      <VStack alignment="leading" spacing={4}>
        <Spacer />
        {clock}
        {taskLine}
        <Spacer />
        {countdownLive ? (
          <ProgressView
            timerInterval={{ lower: new Date(startsAt), upper: new Date(endsAt) }}
            countsDown={false}
            modifiers={[progressViewStyle('linear'), tint(accent)]}
          />
        ) : (
          <Text modifiers={[font({ size: 12 }), foregroundStyle(tertiary)]}>{`${formatMinutes(props?.todayMinutes ?? 0)} focused today`}</Text>
        )}
      </VStack>
    );
  } else if (paused) {
    main = (
      <VStack alignment="leading" spacing={4}>
        <Spacer />
        <Text modifiers={[font({ size: 28, weight: 'semibold' }), foregroundStyle(secondary)]}>Paused</Text>
        {taskLine}
        <Spacer />
        <Text modifiers={[font({ size: 12 }), foregroundStyle(tertiary)]}>Tap to resume</Text>
      </VStack>
    );
  } else {
    const streak = props?.streak ?? 0;
    main = (
      <VStack alignment="leading" spacing={2}>
        <Spacer />
        <Text modifiers={[font({ size: 32, weight: 'semibold' }), monospacedDigit(), foregroundStyle(primary), lineLimit(1)]}>
          {formatMinutes(props?.todayMinutes ?? 0)}
        </Text>
        <HStack spacing={4} alignment="center">
          <Text modifiers={[font({ size: 12 }), foregroundStyle(secondary)]}>today</Text>
          {streak > 0 ? (
            <HStack spacing={2} alignment="center">
              <Image systemName="flame.fill" size={10} modifiers={[foregroundStyle(orange)]} />
              <Text modifiers={[font({ size: 12 }), monospacedDigit(), foregroundStyle(secondary)]}>{`${streak}d`}</Text>
            </HStack>
          ) : null}
        </HStack>
        <Spacer />
        {isSmall ? startButton : <Link destination="patchwork:///pomodoro">{startButton}</Link>}
      </VStack>
    );
  }

  if (isSmall) {
    return (
      <VStack alignment="leading" spacing={4} modifiers={[containerBackground(card, 'widget'), widgetURL('patchwork:///pomodoro')]}>
        {header}
        {main}
      </VStack>
    );
  }

  // Medium: a seven-bar chart of the week's focus minutes beside the timer.
  const week = (props?.week ?? []).slice(-7);
  const peak = Math.max(1, ...week.map((day) => day.minutes));
  const weekTotal = week.reduce((sum, day) => sum + day.minutes, 0);
  const chartHeight = 62;
  const bar = (day: { key: string; weekday: string; minutes: number }, index: number) => {
    const isToday = index === week.length - 1;
    const height = day.minutes > 0 ? Math.max(4, Math.round((day.minutes / peak) * chartHeight)) : 3;
    return (
      <VStack key={day.key} spacing={4} alignment="center" modifiers={[frame({ maxWidth: Infinity })]}>
        <VStack spacing={0} modifiers={[frame({ height: chartHeight, alignment: 'bottom' })]}>
          <Spacer />
          <RoundedRectangle
            cornerRadius={3}
            modifiers={[
              frame({ width: 12, height }),
              foregroundStyle(day.minutes === 0 ? quaternary : isToday ? orange : tertiary),
            ]}
          />
        </VStack>
        <Text modifiers={[font({ size: 10, weight: isToday ? 'bold' : 'medium' }), foregroundStyle(isToday ? orange : secondary)]}>
          {day.weekday}
        </Text>
      </VStack>
    );
  };

  return (
    <HStack spacing={16} alignment="top" modifiers={[containerBackground(card, 'widget'), widgetURL('patchwork:///pomodoro')]}>
      <VStack alignment="leading" spacing={4} modifiers={[frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' })]}>
        {header}
        {main}
      </VStack>
      <VStack alignment="leading" spacing={6} modifiers={[frame({ minWidth: 132, maxWidth: 132, maxHeight: Infinity, alignment: 'topLeading' })]}>
        <HStack spacing={4} alignment="center">
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(secondary)]}>This Week</Text>
          <Spacer />
          <Text modifiers={[font({ size: 12 }), monospacedDigit(), foregroundStyle(tertiary)]}>{formatMinutes(weekTotal)}</Text>
        </HStack>
        <Spacer />
        <HStack spacing={2} alignment="bottom">
          {week.map(bar)}
        </HStack>
      </VStack>
    </HStack>
  );
};

export default createWidget<FocusProps>('FocusWidget', FocusWidgetView);
