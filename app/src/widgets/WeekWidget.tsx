import { Capsule, Circle, HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  background,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  opacity,
  padding,
  widgetAccentedRenderingMode,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { WeekProps, WidgetDay, WidgetScheduleItem, WidgetTask } from './shared/types';

// iOS Week widget, styled after the Things 3 widgets: a seven-day strip with today circled
// in red like Calendar, then today's timed to-dos and the ones without a time.
// See TodayWidget.tsx for why helpers live inside the layout and how Liquid Glass works.
const WeekWidgetView = (props: WeekProps | undefined, env: WidgetEnvironment) => {
  'widget';
  const family = env.widgetFamily ?? 'systemMedium';
  const accented = env.widgetRenderingMode === 'accented';
  const dark = env.colorScheme === 'dark';
  const isLarge = family === 'systemLarge' || family === 'systemExtraLarge';

  const card = dark ? '#1C1C1E' : '#FFFFFF';
  const primary = { type: 'hierarchical', style: 'primary' } as const;
  const secondary = { type: 'hierarchical', style: 'secondary' } as const;
  const tertiary = { type: 'hierarchical', style: 'tertiary' } as const;
  const red = accented ? primary : '#FF3B30';
  const blue = accented ? primary : '#1A7CF5';

  const days: WidgetDay[] = props?.days ?? [];
  const schedule: WidgetScheduleItem[] = props?.schedule ?? [];
  const anytime: WidgetTask[] = props?.anytime ?? [];
  const taskLink = (task: WidgetTask) => task.href ?? `patchwork:///task/${encodeURIComponent(task.uid)}`;

  // Before the first push there are no days; draw the coming week so the strip never sits empty.
  const strip: WidgetDay[] =
    days.length > 0
      ? days.slice(0, 7)
      : Array.from({ length: 7 }, (_, i) => {
          const now = new Date();
          const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
          return {
            key: String(i),
            weekday: date.toLocaleDateString(undefined, { weekday: 'short' }),
            day: date.getDate(),
            count: 0,
          };
        });

  const dayCell = (day: WidgetDay, index: number) => {
    const isToday = index === 0;
    return (
      <VStack key={day.key} spacing={3} alignment="center" modifiers={[frame({ maxWidth: Infinity })]}>
        <Text
          modifiers={[
            font({ size: 10, weight: 'semibold' }),
            foregroundStyle(isToday ? red : secondary),
            lineLimit(1),
          ]}>
          {day.weekday.toUpperCase()}
        </Text>
        <Text
          modifiers={[
            font({ size: 14, weight: isToday ? 'bold' : 'regular' }),
            monospacedDigit(),
            // Accented mode tints everything one colour, so a white digit on a red disc would vanish.
            foregroundStyle(isToday && !accented ? '#FFFFFF' : primary),
            frame({ width: 24, height: 24 }),
            ...(isToday && !accented ? [background(red), clipShape('circle')] : []),
          ]}>
          {String(day.day)}
        </Text>
        <Circle
          modifiers={[
            frame({ width: 4, height: 4 }),
            foregroundStyle(isToday ? red : tertiary),
            opacity(day.count > 0 ? 1 : 0),
          ]}
        />
      </VStack>
    );
  };

  const scheduleRow = (item: WidgetScheduleItem) => (
    <Link key={item.id} destination={item.href}>
      <HStack spacing={8} alignment="center">
        <Text
          modifiers={[
            font({ size: 12 }),
            monospacedDigit(),
            foregroundStyle(item.overdue ? red : secondary),
            lineLimit(1),
            frame({ width: 58, alignment: 'leading' }),
          ]}>
          {item.start}
        </Text>
        <Capsule modifiers={[frame({ width: 3, height: 14 }), foregroundStyle(item.overdue ? red : blue)]} />
        <Text modifiers={[font({ size: 14 }), foregroundStyle(primary), lineLimit(1)]}>{item.title}</Text>
        <Spacer />
        {isLarge && item.end ? (
          <Text modifiers={[font({ size: 11 }), monospacedDigit(), foregroundStyle(tertiary), lineLimit(1)]}>
            {item.end}
          </Text>
        ) : null}
      </HStack>
    </Link>
  );

  const anytimeRow = (task: WidgetTask) => (
    <Link key={task.id} destination={taskLink(task)}>
      <HStack spacing={8} alignment="center">
        <Image systemName="square" size={15} modifiers={[foregroundStyle(tertiary)]} />
        <Text modifiers={[font({ size: 14 }), foregroundStyle(primary), lineLimit(1)]}>{task.title}</Text>
        <Spacer />
        {task.bucket === 'overdue' ? (
          <Image systemName="flag.fill" size={9} modifiers={[foregroundStyle(red)]} />
        ) : null}
      </HStack>
    </Link>
  );

  const sectionLabel = (label: string, extra: number) => (
    <HStack spacing={4} modifiers={[padding({ top: 2 })]}>
      <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(secondary)]}>{label}</Text>
      {extra > 0 ? (
        <Text modifiers={[font({ size: 12 }), foregroundStyle(tertiary)]}>{`+${extra} more`}</Text>
      ) : null}
    </HStack>
  );

  const empty = schedule.length === 0 && anytime.length === 0;
  const emptyText = (
    <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary)]}>Nothing planned for today.</Text>
  );

  let body;
  if (empty) {
    body = emptyText;
  } else if (!isLarge) {
    // Medium: three rows under the strip, timed to-dos first.
    const timed = schedule.slice(0, 3);
    const loose = anytime.slice(0, 3 - timed.length);
    body = (
      <VStack alignment="leading" spacing={6}>
        {timed.map(scheduleRow)}
        {loose.map(anytimeRow)}
      </VStack>
    );
  } else {
    // Large: the whole schedule, then the rest under "Anytime", inside one row budget.
    let budget = 11;
    const timed = schedule.slice(0, Math.max(0, budget - (anytime.length > 0 ? 3 : 1)));
    budget -= timed.length + (timed.length > 0 ? 1 : 0);
    const loose = anytime.slice(0, Math.max(0, budget - 1));
    body = (
      <VStack alignment="leading" spacing={7}>
        {timed.length > 0 ? sectionLabel('Schedule', schedule.length - timed.length) : null}
        {timed.map(scheduleRow)}
        {loose.length > 0 ? sectionLabel('Anytime', anytime.length - loose.length) : null}
        {loose.map(anytimeRow)}
      </VStack>
    );
  }

  return (
    <VStack
      alignment="leading"
      spacing={isLarge ? 10 : 8}
      modifiers={[containerBackground(card, 'widget'), widgetURL('patchwork:///calendar')]}>
      {isLarge ? (
        <HStack spacing={6} alignment="center">
          <Image
            systemName="calendar"
            size={14}
            modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(red), widgetAccentedRenderingMode('accented')]}
          />
          <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(primary)]}>This Week</Text>
          <Spacer />
          <Link destination="patchwork:///new-task">
            <Image
              systemName="plus"
              size={15}
              modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle(blue), widgetAccentedRenderingMode('accented')]}
            />
          </Link>
        </HStack>
      ) : null}
      <Link destination="patchwork:///calendar">
        <HStack spacing={0} alignment="top">
          {strip.map(dayCell)}
        </HStack>
      </Link>
      {body}
      <Spacer />
    </VStack>
  );
};

export default createWidget<WeekProps>('WeekWidget', WeekWidgetView);
